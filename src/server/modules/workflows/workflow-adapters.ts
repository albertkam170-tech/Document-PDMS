import "server-only";
import { Prisma } from "@prisma/client";
import type { Db, Tx } from "@/server/db/prisma";
import { notFound } from "@/server/http/errors";
import type { PermissionCode } from "@/server/rbac/permissions";
import type { PermissionScope } from "@/server/rbac/authorize";
import { parseDay } from "@/server/domain/dates";
import { statusContext } from "@/server/modules/documents/document-stats";
import { refreshCurrentStage } from "@/server/modules/projects/stage.service";
import type { ConditionContext } from "./workflow-condition";
import type { EntityType, WorkflowCategory } from "./workflow.schema";

/**
 * An adapter connects the generic engine to one kind of record: how to load it,
 * whether it may be submitted, and what its status becomes at each outcome.
 * The engine never writes entity tables itself; adapters do, inside the
 * engine's transaction.
 */
export type Subject = {
  entityType: EntityType;
  id: string;
  projectId: string;
  title: string;
  subtitle: string | null;
  link: string;
  status: string;
  lifecycleStageId: string | null;
  documentCategoryId: string | null;
  scope: PermissionScope;
  fields: ConditionContext;
};

export type HistoryEntry = { action: string; actorId: string; levelNo?: number | null; comment?: string | null; workflowTaskId?: string | null };

export interface Adapter {
  entityType: EntityType;
  category: WorkflowCategory;
  /** Table locked with SELECT … FOR UPDATE while starting, so two submissions cannot race. */
  table: string;
  label: string;
  submitPermission: PermissionCode;
  viewPermission: PermissionCode;
  /** Without an active workflow the record keeps its manual decision path (false) or cannot be submitted (true). */
  workflowRequired: boolean;
  load(db: Db, id: string): Promise<Subject>;
  /** Why the record cannot be submitted now, or null. */
  blocker(db: Db, s: Subject): Promise<string | null>;
  onStart(tx: Tx, s: Subject, actorId: string): Promise<void>;
  onApproved(tx: Tx, s: Subject, actorId: string): Promise<void>;
  /** Rejected for good (onReject = TERMINATE). */
  onRejected(tx: Tx, s: Subject, actorId: string): Promise<void>;
  /** Sent back to the submitter to change and resubmit. */
  onReturned(tx: Tx, s: Subject, actorId: string): Promise<void>;
  onCancelled(tx: Tx, s: Subject, actorId: string): Promise<void>;
  /** Extra per-entity history (documents keep DocumentApprovals). */
  record?(tx: Tx, s: Subject, e: HistoryEntry): Promise<void>;
}

const projectTab = (projectId: string, tab: string) => `/projects/${projectId}?tab=${tab}`;

const documentAdapter: Adapter = {
  entityType: "DOCUMENT",
  category: "DOCUMENT",
  table: "ProjectDocuments",
  label: "Document",
  submitPermission: "document:submit",
  viewPermission: "document:view",
  workflowRequired: true,
  async load(db, id) {
    const d = await db.projectDocument.findFirst({
      where: { id, deletedAt: null },
      include: {
        documentCategory: { select: { id: true, code: true, lifecycleStageId: true } },
        projectStage: { select: { lifecycleStage: { select: { code: true } } } },
      },
    });
    if (!d) throw notFound("Document");
    return {
      entityType: "DOCUMENT",
      id: d.id,
      projectId: d.projectId,
      title: d.name,
      subtitle: `${d.documentNumber} · v${d.currentVersionNo}`,
      link: `/documents/${d.id}`,
      status: d.status,
      lifecycleStageId: d.documentCategory.lifecycleStageId,
      documentCategoryId: d.documentCategory.id,
      scope: { departmentId: d.departmentId, lifecycleStageId: d.documentCategory.lifecycleStageId, documentCategoryId: d.documentCategory.id },
      fields: { "document.categoryCode": d.documentCategory.code, "stage.code": d.projectStage.lifecycleStage.code, "entity.type": "DOCUMENT" },
    };
  },
  async blocker(db, s) {
    const d = await db.projectDocument.findUniqueOrThrow({ where: { id: s.id }, select: { currentVersionNo: true, status: true } });
    if (d.currentVersionNo < 1) return "Upload a file before submitting the document";
    if (!["DRAFT", "REVISION_REQUIRED", "REJECTED"].includes(d.status)) {
      return `A document that is ${d.status.toLowerCase().replace(/_/g, " ")} cannot be submitted; upload a new version first`;
    }
    return null;
  },
  async onStart(tx, s, actorId) {
    await tx.projectDocument.update({ where: { id: s.id }, data: { status: "UNDER_REVIEW", submittedAt: new Date(), approvedAt: null, approvedById: null, updatedById: actorId } });
  },
  async onApproved(tx, s, actorId) {
    await tx.projectDocument.update({ where: { id: s.id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: actorId, updatedById: actorId } });
  },
  async onRejected(tx, s, actorId) {
    await tx.projectDocument.update({ where: { id: s.id }, data: { status: "REJECTED", updatedById: actorId } });
  },
  async onReturned(tx, s, actorId) {
    await tx.projectDocument.update({ where: { id: s.id }, data: { status: "REVISION_REQUIRED", updatedById: actorId } });
  },
  async onCancelled(tx, s, actorId) {
    await tx.projectDocument.update({ where: { id: s.id }, data: { status: "DRAFT", submittedAt: null, updatedById: actorId } });
  },
  async record(tx, s, e) {
    const doc = await tx.projectDocument.findUniqueOrThrow({ where: { id: s.id }, select: { currentVersionNo: true } });
    const version = await tx.documentVersion.findUnique({ where: { documentId_versionNo: { documentId: s.id, versionNo: doc.currentVersionNo } }, select: { id: true } });
    await tx.documentApproval.create({
      data: {
        documentId: s.id,
        versionId: version?.id ?? null,
        workflowTaskId: e.workflowTaskId ?? null,
        actorId: e.actorId,
        action: e.action,
        levelNo: e.levelNo ?? null,
        comment: e.comment ?? null,
      },
    });
  },
};

const changeRequestAdapter: Adapter = {
  entityType: "CHANGE_REQUEST",
  category: "CHANGE_REQUEST",
  table: "ChangeRequests",
  label: "Change request",
  submitPermission: "tracking:submit",
  viewPermission: "tracking:view",
  workflowRequired: false,
  async load(db, id) {
    const c = await db.changeRequest.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw notFound("Change request");
    return {
      entityType: "CHANGE_REQUEST",
      id: c.id,
      projectId: c.projectId,
      title: c.title,
      subtitle: c.code,
      link: projectTab(c.projectId, "tracking"),
      status: c.status,
      lifecycleStageId: null,
      documentCategoryId: null,
      scope: {},
      fields: { "entity.amount": Number(c.impactCost), "entity.scheduleDays": c.impactScheduleDays, "entity.type": "CHANGE_REQUEST" },
    };
  },
  async blocker(_db, s) {
    return s.status === "DRAFT" ? null : "Only a draft change request can be submitted";
  },
  async onStart(tx, s, actorId) {
    await tx.changeRequest.update({ where: { id: s.id }, data: { status: "UNDER_REVIEW", updatedById: actorId } });
  },
  async onApproved(tx, s, actorId) {
    await tx.changeRequest.update({ where: { id: s.id }, data: { status: "APPROVED", decidedById: actorId, decidedAt: new Date(), updatedById: actorId } });
  },
  async onRejected(tx, s, actorId) {
    await tx.changeRequest.update({ where: { id: s.id }, data: { status: "REJECTED", decidedById: actorId, decidedAt: new Date(), updatedById: actorId } });
  },
  async onReturned(tx, s, actorId) {
    await tx.changeRequest.update({ where: { id: s.id }, data: { status: "DRAFT", updatedById: actorId } });
  },
  async onCancelled(tx, s, actorId) {
    await tx.changeRequest.update({ where: { id: s.id }, data: { status: "DRAFT", updatedById: actorId } });
  },
};

const budgetAdapter: Adapter = {
  entityType: "BUDGET",
  category: "BUDGET",
  table: "ProjectBudgets",
  label: "Budget line",
  submitPermission: "budget:submit",
  viewPermission: "budget:view",
  workflowRequired: false,
  async load(db, id) {
    const b = await db.projectBudget.findFirst({ where: { id, deletedAt: null } });
    if (!b) throw notFound("Budget line");
    return {
      entityType: "BUDGET",
      id: b.id,
      projectId: b.projectId,
      title: b.lineItem,
      subtitle: `${b.costCategory} · ${new Prisma.Decimal(b.budgetAmount).toFixed(0)}`,
      link: projectTab(b.projectId, "cost"),
      status: b.status,
      lifecycleStageId: null,
      documentCategoryId: null,
      scope: {},
      fields: { "entity.amount": Number(b.budgetAmount), "entity.type": "BUDGET" },
    };
  },
  async blocker(_db, s) {
    return s.status === "DRAFT" || s.status === "REJECTED" ? null : "Only a draft or rejected budget line can be submitted";
  },
  async onStart(tx, s, actorId) {
    await tx.projectBudget.update({ where: { id: s.id }, data: { status: "SUBMITTED", approvedById: null, approvedAt: null, updatedById: actorId } });
  },
  async onApproved(tx, s, actorId) {
    await tx.projectBudget.update({ where: { id: s.id }, data: { status: "APPROVED", approvedById: actorId, approvedAt: new Date(), updatedById: actorId } });
  },
  async onRejected(tx, s, actorId) {
    await tx.projectBudget.update({ where: { id: s.id }, data: { status: "REJECTED", updatedById: actorId } });
  },
  async onReturned(tx, s, actorId) {
    await tx.projectBudget.update({ where: { id: s.id }, data: { status: "DRAFT", updatedById: actorId } });
  },
  async onCancelled(tx, s, actorId) {
    await tx.projectBudget.update({ where: { id: s.id }, data: { status: "DRAFT", updatedById: actorId } });
  },
};

const closureAdapter: Adapter = {
  entityType: "CLOSURE",
  category: "CLOSURE",
  table: "ProjectClosures",
  label: "Project closure",
  submitPermission: "closure:submit",
  viewPermission: "closure:view",
  workflowRequired: false,
  async load(db, id) {
    const c = await db.projectClosure.findUnique({ where: { id }, include: { project: { select: { code: true, name: true } } } });
    if (!c) throw notFound("Project closure");
    return {
      entityType: "CLOSURE",
      id: c.id,
      projectId: c.projectId,
      title: `Closure of ${c.project.name}`,
      subtitle: c.project.code,
      link: projectTab(c.projectId, "closure"),
      status: c.status,
      lifecycleStageId: null,
      documentCategoryId: null,
      scope: {},
      fields: { "entity.type": "CLOSURE" },
    };
  },
  async blocker(db, s) {
    if (s.status !== "DRAFT") return "Only a draft closure can be submitted";
    const c = await db.projectClosure.findUniqueOrThrow({ where: { id: s.id } });
    const missing = [
      !c.deliverablesVerified && "verify the final deliverables",
      !c.uatSignedOffAt && "record the user acceptance sign-off",
      !c.closureSummary && "write the closure summary",
    ].filter(Boolean);
    return missing.length ? `Before submitting: ${missing.join(", ")}` : null;
  },
  async onStart(tx, s, actorId) {
    await tx.projectClosure.update({ where: { id: s.id }, data: { status: "SUBMITTED", updatedById: actorId } });
  },
  async onApproved(tx, s, actorId) {
    await tx.projectClosure.update({ where: { id: s.id }, data: { status: "APPROVED", approvedAt: new Date(), updatedById: actorId } });
  },
  // A closure has no rejected state: it returns to draft either way.
  async onRejected(tx, s, actorId) {
    await tx.projectClosure.update({ where: { id: s.id }, data: { status: "DRAFT", approvedAt: null, updatedById: actorId } });
  },
  async onReturned(tx, s, actorId) {
    await tx.projectClosure.update({ where: { id: s.id }, data: { status: "DRAFT", approvedAt: null, updatedById: actorId } });
  },
  async onCancelled(tx, s, actorId) {
    await tx.projectClosure.update({ where: { id: s.id }, data: { status: "DRAFT", updatedById: actorId } });
  },
};

const stageAdapter: Adapter = {
  entityType: "PROJECT_STAGE",
  category: "STAGE_GATE",
  table: "ProjectStages",
  label: "Stage gate",
  submitPermission: "lifecycle:submit",
  viewPermission: "lifecycle:view",
  workflowRequired: false,
  async load(db, id) {
    const st = await db.projectStage.findUnique({ where: { id }, include: { lifecycleStage: { select: { id: true, code: true, name: true } } } });
    if (!st) throw notFound("Stage");
    return {
      entityType: "PROJECT_STAGE",
      id: st.id,
      projectId: st.projectId,
      title: `Stage gate: ${st.lifecycleStage.name}`,
      subtitle: st.lifecycleStage.code,
      link: projectTab(st.projectId, "stages"),
      status: st.status,
      lifecycleStageId: st.lifecycleStage.id,
      documentCategoryId: null,
      scope: { lifecycleStageId: st.lifecycleStage.id },
      fields: { "stage.code": st.lifecycleStage.code, "entity.type": "PROJECT_STAGE" },
    };
  },
  async blocker(_db, s) {
    return s.status === "IN_PROGRESS" || s.status === "NOT_STARTED" ? null : `A stage that is ${s.status.toLowerCase().replace(/_/g, " ")} cannot be submitted for its gate`;
  },
  async onStart(tx, s, actorId) {
    await tx.projectStage.update({ where: { id: s.id }, data: { status: "PENDING_APPROVAL", updatedById: actorId } });
  },
  async onApproved(tx, s, actorId) {
    const st = await tx.projectStage.findUniqueOrThrow({ where: { id: s.id } });
    const { today } = await statusContext();
    await tx.projectStage.update({
      where: { id: s.id },
      data: { status: "APPROVED", approvedAt: new Date(), actualEnd: st.actualEnd ?? parseDay(today), updatedById: actorId },
    });
    await refreshCurrentStage(tx, s.projectId, actorId);
  },
  async onRejected(tx, s, actorId) {
    await tx.projectStage.update({ where: { id: s.id }, data: { status: "IN_PROGRESS", updatedById: actorId } });
  },
  async onReturned(tx, s, actorId) {
    await tx.projectStage.update({ where: { id: s.id }, data: { status: "IN_PROGRESS", updatedById: actorId } });
  },
  async onCancelled(tx, s, actorId) {
    await tx.projectStage.update({ where: { id: s.id }, data: { status: "IN_PROGRESS", updatedById: actorId } });
  },
};

export const ADAPTERS: Record<EntityType, Adapter> = {
  DOCUMENT: documentAdapter,
  CHANGE_REQUEST: changeRequestAdapter,
  BUDGET: budgetAdapter,
  CLOSURE: closureAdapter,
  PROJECT_STAGE: stageAdapter,
};

export function adapterFor(entityType: string): Adapter {
  const a = ADAPTERS[entityType as EntityType];
  if (!a) throw notFound("Workflow entity type");
  return a;
}
