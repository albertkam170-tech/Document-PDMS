import "server-only";
import { z } from "zod";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, invalidState } from "@/server/http/errors";
import { assertPermission, assertProjectAccess } from "@/server/rbac/authorize";
import { parseDay } from "@/server/domain/dates";
import { text } from "@/server/modules/common/schema";
import { statusContext } from "@/server/modules/documents/document-stats";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";
import { assertManualDecisionAllowed } from "@/server/modules/workflows/workflow-guards";
import { submitSchema } from "@/server/modules/workflows/workflow.schema";

export const closureUpdateSchema = z
  .object({
    finalReview: text(20_000),
    deliverablesVerified: z.boolean(),
    /** true records the sign-off by the current user now; false clears it. */
    uatSignedOff: z.boolean(),
    handoverNotes: text(20_000),
    closureSummary: text(20_000),
  })
  .partial();

export const closureDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "RETURN"]),
  comment: z.string().trim().max(2000).optional(),
});

const include = { uatSignedOffBy: { select: { id: true, fullName: true } } } as const;

/** Readiness checks shown before submitting closure. Blocking ones stop submission. */
async function readiness(db: Db, projectId: string) {
  const [requiredDocs, approvedDocs, openIssues, openRisks, openChanges, openTasks] = await Promise.all([
    db.projectDocument.count({ where: { projectId, deletedAt: null, isRequired: true } }),
    db.projectDocument.count({ where: { projectId, deletedAt: null, isRequired: true, status: { in: ["APPROVED", "ARCHIVED"] } } }),
    db.projectIssue.count({ where: { projectId, deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } } }),
    db.projectRisk.count({ where: { projectId, deletedAt: null, status: { not: "CLOSED" } } }),
    db.changeRequest.count({ where: { projectId, deletedAt: null, status: { in: ["DRAFT", "SUBMITTED", "UNDER_REVIEW"] } } }),
    db.projectTask.count({ where: { projectId, deletedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] } } }),
  ]);
  return [
    { key: "documents", label: "Required documents approved", detail: `${approvedDocs} of ${requiredDocs}`, ok: approvedDocs === requiredDocs, blocking: false },
    { key: "issues", label: "No open issues", detail: `${openIssues} open`, ok: openIssues === 0, blocking: false },
    { key: "risks", label: "All risks closed", detail: `${openRisks} not closed`, ok: openRisks === 0, blocking: false },
    { key: "changes", label: "No undecided change requests", detail: `${openChanges} undecided`, ok: openChanges === 0, blocking: false },
    { key: "tasks", label: "All WBS tasks completed or cancelled", detail: `${openTasks} open`, ok: openTasks === 0, blocking: false },
  ];
}

async function guard(projectId: string, actor: AuthUser, code: Parameters<typeof assertPermission>[1]) {
  assertPermission(actor, code);
  await assertProjectAccess(prisma, actor, projectId);
  return prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { id: true, status: true, actualEnd: true } });
}

async function current(db: Db, projectId: string) {
  return db.projectClosure.findUnique({ where: { projectId }, include });
}

export const closureService = {
  async get(projectId: string, actor: AuthUser) {
    const project = await guard(projectId, actor, "closure:view");
    const closure = await current(prisma, projectId);
    return {
      projectStatus: project.status,
      closure: closure ?? {
        id: null,
        projectId,
        finalReview: null,
        deliverablesVerified: false,
        uatSignedOffAt: null,
        uatSignedOffBy: null,
        handoverNotes: null,
        closureSummary: null,
        status: "DRAFT",
        approvedAt: null,
        archivedAt: null,
      },
      checks: await readiness(prisma, projectId),
      // Whether sign-off runs through a CLOSURE workflow (then the UI shows the approval panel).
      workflow: closure
        ? await (async () => {
            const open = await workflowRuntime.openInstance(prisma, "CLOSURE", closure.id);
            const def = open ? null : await workflowRuntime.governing(prisma, "CLOSURE", closure.id);
            return open || def ? { code: open?.workflowDefinition.code ?? def!.code, inReview: !!open } : null;
          })()
        : null,
    };
  },

  async update(projectId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    const project = await guard(projectId, actor, "closure:edit");
    if (project.status === "ARCHIVED") throw invalidState("The project is archived");
    const { uatSignedOff, ...fields } = closureUpdateSchema.parse(body);
    await prisma.$transaction(async (tx) => {
      const before = await current(tx, projectId);
      if (before && before.status !== "DRAFT") throw invalidState("Closure is submitted; it must be returned before it can be edited");
      const data = {
        ...fields,
        ...(uatSignedOff === undefined
          ? {}
          : uatSignedOff
            ? { uatSignedOffAt: before?.uatSignedOffAt ?? new Date(), uatSignedOffById: before?.uatSignedOffById ?? actor.id }
            : { uatSignedOffAt: null, uatSignedOffById: null }),
        updatedById: actor.id,
      };
      const after = await tx.projectClosure.upsert({
        where: { projectId },
        create: { projectId, ...data, createdById: actor.id },
        update: data,
        include,
      });
      await audit({ action: before ? "UPDATE" : "CREATE", entityType: "ProjectClosure", entityId: after.id, projectId, before, after }, meta, tx);
    });
    return this.get(projectId, actor);
  },

  /** DRAFT → SUBMITTED. Needs verified deliverables, user-acceptance sign-off and a closure summary. */
  /** Starts the CLOSURE workflow when one is active; otherwise DRAFT → SUBMITTED for the sponsor's decision. */
  async submit(projectId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "closure:submit");
    const { comment } = submitSchema.parse(body ?? {});
    const existing = await current(prisma, projectId);
    if (existing) {
      const started = await workflowRuntime.start("CLOSURE", existing.id, comment, actor, meta);
      if (started) return this.get(projectId, actor);
    }
    await prisma.$transaction(async (tx) => {
      const c = await current(tx, projectId);
      if (c && c.status !== "DRAFT") throw invalidState("Only a draft closure can be submitted");
      const missing = [
        !c?.deliverablesVerified && "verify the final deliverables",
        !c?.uatSignedOffAt && "record the user acceptance sign-off",
        !c?.closureSummary && "write the closure summary",
      ].filter(Boolean);
      if (!c || missing.length) throw badRequest(`Before submitting: ${missing.join(", ")}`);
      await tx.projectClosure.update({ where: { projectId }, data: { status: "SUBMITTED", updatedById: actor.id } });
      await audit({ action: "SUBMIT", entityType: "ProjectClosure", entityId: c.id, projectId, before: { status: c.status }, after: { status: "SUBMITTED" } }, meta, tx);
    });
    return this.get(projectId, actor);
  },

  /** Sponsor/executive decision: approve, or return to draft with a comment. */
  async decide(projectId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "closure:approve");
    const { decision, comment } = closureDecisionSchema.parse(body);
    if (decision === "RETURN" && !comment) throw badRequest("Say what needs to change when returning the closure", { field: "comment" });
    await prisma.$transaction(async (tx) => {
      const c = await current(tx, projectId);
      if (!c || c.status !== "SUBMITTED") throw invalidState("Only a submitted closure can be approved or returned");
      await assertManualDecisionAllowed(tx, "CLOSURE", c.id);
      const status = decision === "APPROVE" ? "APPROVED" : "DRAFT";
      await tx.projectClosure.update({
        where: { projectId },
        data: { status, approvedAt: decision === "APPROVE" ? new Date() : null, updatedById: actor.id },
      });
      await audit(
        { action: decision === "APPROVE" ? "APPROVE" : "REVISION", entityType: "ProjectClosure", entityId: c.id, projectId, before: { status: c.status }, after: { status, comment } },
        meta,
        tx,
      );
    });
    return this.get(projectId, actor);
  },

  /**
   * Final step after closure approval: the project becomes ARCHIVED and
   * read-only, approved documents are archived, and the closure stage closed.
   */
  async archive(projectId: string, actor: AuthUser, meta: RequestMeta) {
    const project = await guard(projectId, actor, "closure:approve");
    if (project.status === "ARCHIVED") throw invalidState("The project is already archived");
    const { today } = await statusContext();
    await prisma.$transaction(async (tx) => {
      const c = await current(tx, projectId);
      if (!c || c.status !== "APPROVED") throw invalidState("Approve the project closure before archiving");
      const now = new Date();
      const docs = await tx.projectDocument.updateMany({
        where: { projectId, deletedAt: null, status: "APPROVED" },
        data: { status: "ARCHIVED", archivedAt: now, updatedById: actor.id },
      });
      await tx.projectStage.updateMany({ where: { projectId, status: { not: "APPROVED" } }, data: { status: "CLOSED", updatedById: actor.id } });
      await tx.projectClosure.update({ where: { projectId }, data: { status: "ARCHIVED", archivedAt: now, updatedById: actor.id } });
      await tx.project.update({
        where: { id: projectId },
        data: { status: "ARCHIVED", archivedAt: now, actualEnd: project.actualEnd ?? parseDay(today), currentStageCode: null, updatedById: actor.id },
      });
      await audit(
        { action: "UPDATE", entityType: "Project", entityId: projectId, projectId, before: { status: project.status }, after: { status: "ARCHIVED", archivedDocuments: docs.count } },
        meta,
        tx,
      );
    });
    return this.get(projectId, actor);
  },
};
