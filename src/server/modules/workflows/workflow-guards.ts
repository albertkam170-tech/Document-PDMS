import "server-only";
import type { Db } from "@/server/db/prisma";
import { invalidState } from "@/server/http/errors";
import { workflowRuntime } from "./workflow-runtime.service";
import type { EntityType } from "./workflow.schema";

/**
 * Guards for the manual decision paths that predate the workflow engine
 * (budget approve, change-request decide, closure decision, stage approve).
 * Once an active workflow covers a record, or one is running on it, the
 * decision can only be made through the approval inbox.
 */
export async function assertManualDecisionAllowed(db: Db, entityType: EntityType, entityId: string) {
  const open = await workflowRuntime.openInstance(db, entityType, entityId);
  if (open) throw invalidState(`Workflow ${open.workflowDefinition.code} is running on this record; decide it in the approval inbox`);
  const def = await workflowRuntime.governing(db, entityType, entityId);
  if (def) throw invalidState(`Approvals for this record run through workflow ${def.code}; submit it for approval instead`);
}

/** Records under review are frozen until the workflow finishes or is withdrawn. */
export async function assertNotInReview(db: Db, entityType: EntityType, entityId: string) {
  const open = await workflowRuntime.openInstance(db, entityType, entityId);
  if (open) throw invalidState(`This record is under review in workflow ${open.workflowDefinition.code}; withdraw the submission to change it`);
}
