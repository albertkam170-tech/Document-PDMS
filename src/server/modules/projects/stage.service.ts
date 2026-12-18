import "server-only";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, notFound } from "@/server/http/errors";
import { assertProjectAccess } from "@/server/rbac/authorize";
import { dayOf, parseDay } from "@/server/domain/dates";
import {
  DOCUMENT_STATUS_COLOR,
  effectiveStatus,
  emptySummary,
  finish,
  statusContext,
  tally,
} from "@/server/modules/documents/document-stats";
import type { UpdateStageInput } from "./project.schema";

const day = (d: Date | null) => (d ? dayOf(d) : null);

/** The current stage is the first one (by sequence) that is not yet approved or closed. */
export async function refreshCurrentStage(db: Db, projectId: string, actorId: string) {
  const open = await db.projectStage.findFirst({
    where: { projectId, status: { notIn: ["APPROVED", "CLOSED"] } },
    include: { lifecycleStage: { select: { code: true } } },
    orderBy: { lifecycleStage: { sequence: "asc" } },
  });
  await db.project.update({
    where: { id: projectId },
    data: { currentStageCode: open?.lifecycleStage.code ?? null, updatedById: actorId },
  });
}

/**
 * Per-stage document matrix for one project (spec §14): the documents of each
 * stage with their effective status and colour, plus counts and completion.
 */
async function documentMap(projectId: string, user: AuthUser) {
  await assertProjectAccess(prisma, user, projectId);
  const { today, pendingWindowDays } = await statusContext();

  const stages = await prisma.projectStage.findMany({
    where: { projectId },
    include: {
      lifecycleStage: { select: { id: true, code: true, name: true, sequence: true, color: true } },
      documents: {
        where: { deletedAt: null },
        select: {
          id: true,
          documentNumber: true,
          name: true,
          status: true,
          isRequired: true,
          dueDate: true,
          currentVersionNo: true,
          documentCategory: { select: { id: true, code: true, name: true, sequence: true } },
          owner: { select: { id: true, fullName: true } },
        },
        orderBy: [{ documentCategory: { sequence: "asc" } }, { documentNumber: "asc" }],
      },
    },
    orderBy: { lifecycleStage: { sequence: "asc" } },
  });

  const overall = emptySummary();
  let overallDone = 0;
  const result = stages.map((s) => {
    const summary = emptySummary();
    let done = 0;
    const documents = s.documents.map((d) => {
      const status = effectiveStatus(d, today, pendingWindowDays);
      tally(summary, status, d.isRequired);
      tally(overall, status, d.isRequired);
      if (d.isRequired && status === "APPROVED") {
        done++;
        overallDone++;
      }
      return {
        id: d.id,
        documentNumber: d.documentNumber,
        name: d.name,
        category: d.documentCategory,
        owner: d.owner,
        isRequired: d.isRequired,
        dueDate: day(d.dueDate),
        currentVersionNo: d.currentVersionNo,
        status,
        color: DOCUMENT_STATUS_COLOR[status],
      };
    });
    return {
      id: s.id,
      lifecycleStage: s.lifecycleStage,
      status: s.status,
      plannedStart: day(s.plannedStart),
      plannedEnd: day(s.plannedEnd),
      actualStart: day(s.actualStart),
      actualEnd: day(s.actualEnd),
      approvedAt: s.approvedAt,
      remarks: s.remarks,
      summary: finish(summary, done),
      documents,
    };
  });

  return { projectId, asOf: today, overall: finish(overall, overallDone), stages: result };
}

export const stageService = {
  documentMap,

  /** Stages with their summaries (the map without the document lists). */
  async list(projectId: string, user: AuthUser) {
    const map = await documentMap(projectId, user);
    return map.stages.map((stage) => {
      const { documents, ...rest } = stage;
      void documents;
      return rest;
    });
  },

  /**
   * Adds ProjectStages for lifecycle stages activated after the project was
   * created. Existing stages are left untouched. Returns the number added.
   */
  async sync(projectId: string, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    return prisma.$transaction(async (tx) => {
      const [active, existing] = await Promise.all([
        tx.lifecycleStage.findMany({ where: { isActive: true }, select: { id: true, code: true } }),
        tx.projectStage.findMany({ where: { projectId }, select: { lifecycleStageId: true } }),
      ]);
      const have = new Set(existing.map((e) => e.lifecycleStageId));
      const missing = active.filter((a) => !have.has(a.id));
      for (const m of missing) {
        await tx.projectStage.create({
          data: { projectId, lifecycleStageId: m.id, createdById: actor.id, updatedById: actor.id },
        });
      }
      if (missing.length) {
        await refreshCurrentStage(tx, projectId, actor.id);
        await audit(
          { action: "CREATE", entityType: "ProjectStage", projectId, after: { added: missing.map((m) => m.code) } },
          meta,
          tx,
        );
      }
      return { added: missing.length };
    });
  },

  /**
   * Updates dates, status and remarks. Starting a stage fills its actual start;
   * approving or closing it fills its actual end. Formal stage-gate approval
   * through a workflow arrives in phase 3; until then lifecycle:approve is
   * required to set APPROVED.
   */
  async update(stageId: string, input: UpdateStageInput, actor: AuthUser, meta: RequestMeta, canApprove: boolean) {
    const stage = await prisma.projectStage.findUnique({ where: { id: stageId } });
    if (!stage) throw notFound("Stage");
    await assertProjectAccess(prisma, actor, stage.projectId);
    if (input.status === "APPROVED" && stage.status !== "APPROVED" && !canApprove) {
      throw badRequest("Approving a stage requires the lifecycle:approve permission");
    }

    const plannedStart = input.plannedStart === undefined ? stage.plannedStart : input.plannedStart;
    const plannedEnd = input.plannedEnd === undefined ? stage.plannedEnd : input.plannedEnd;
    if (plannedStart && plannedEnd && plannedEnd < plannedStart) throw badRequest("Planned end must be on or after planned start");

    const { today } = await statusContext();
    const data: Parameters<typeof prisma.projectStage.update>[0]["data"] = { ...input, updatedById: actor.id };
    if (input.status === "IN_PROGRESS" && !stage.actualStart && input.actualStart === undefined) data.actualStart = parseDay(today);
    if ((input.status === "APPROVED" || input.status === "CLOSED") && !stage.actualEnd && input.actualEnd === undefined) {
      data.actualEnd = parseDay(today);
    }
    if (input.status === "APPROVED" && stage.status !== "APPROVED") {
      data.approvedAt = new Date();
    }

    return prisma.$transaction(async (tx) => {
      const after = await tx.projectStage.update({ where: { id: stageId }, data });
      if (input.status && input.status !== stage.status) await refreshCurrentStage(tx, stage.projectId, actor.id);
      await audit(
        { action: "UPDATE", entityType: "ProjectStage", entityId: stageId, projectId: stage.projectId, before: stage, after },
        meta,
        tx,
      );
      return {
        id: after.id,
        status: after.status,
        plannedStart: day(after.plannedStart),
        plannedEnd: day(after.plannedEnd),
        actualStart: day(after.actualStart),
        actualEnd: day(after.actualEnd),
        approvedAt: after.approvedAt,
        remarks: after.remarks,
      };
    });
  },
};
