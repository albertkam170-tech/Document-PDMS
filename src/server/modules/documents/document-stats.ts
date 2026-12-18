import "server-only";
import { prisma } from "@/server/db/prisma";
import { DOCUMENT_STATUS_COLOR, type DocumentStatus } from "@/server/domain/constants";
import { effectiveStatus, todayIn } from "@/server/domain/dates";
import { getConfigNumber, getConfigString } from "@/server/modules/config/config.service";

/**
 * Completion = approved (or archived after approval) required documents ÷
 * required documents. Computed from live rows rather than the stored
 * Projects.completionPct, so it is never stale.
 */
const pct = (done: number, total: number) => (total === 0 ? 0 : Math.round((done / total) * 1000) / 10);

export async function completionByProject(projectIds: string[]): Promise<Map<string, number>> {
  if (!projectIds.length) return new Map();
  const groups = await prisma.projectDocument.groupBy({
    by: ["projectId", "status"],
    where: { projectId: { in: projectIds }, deletedAt: null, isRequired: true },
    _count: { _all: true },
  });
  const totals = new Map<string, { done: number; total: number }>();
  for (const g of groups) {
    const t = totals.get(g.projectId) ?? { done: 0, total: 0 };
    t.total += g._count._all;
    if (g.status === "APPROVED") t.done += g._count._all;
    totals.set(g.projectId, t);
  }
  return new Map([...totals].map(([id, t]) => [id, pct(t.done, t.total)]));
}

/** Business "today" and the window in which a not-started document counts as pending. */
export async function statusContext() {
  const [tz, pendingWindowDays] = await Promise.all([
    getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta"),
    getConfigNumber("DOCUMENT.PENDING_WINDOW_DAYS", 7),
  ]);
  return { today: todayIn(tz), pendingWindowDays };
}

export type StageSummary = {
  required: number;
  total: number;
  submitted: number;
  approved: number;
  pending: number;
  overdue: number;
  revision: number;
  notStarted: number;
  completionPct: number;
};

export const emptySummary = (): StageSummary => ({
  required: 0,
  total: 0,
  submitted: 0,
  approved: 0,
  pending: 0,
  overdue: 0,
  revision: 0,
  notStarted: 0,
  completionPct: 0,
});

/** Adds one document (with its effective status) to a summary. */
export function tally(s: StageSummary, status: DocumentStatus, isRequired: boolean) {
  s.total++;
  if (isRequired) s.required++;
  switch (status) {
    case "APPROVED":
      s.approved++;
      break;
    case "SUBMITTED":
    case "UNDER_REVIEW":
      s.submitted++;
      break;
    case "OVERDUE":
      s.overdue++;
      break;
    case "REVISION_REQUIRED":
    case "REJECTED":
      s.revision++;
      break;
    case "PENDING":
    case "DRAFT":
      s.pending++;
      break;
    case "NOT_STARTED":
      s.notStarted++;
      break;
    case "ARCHIVED":
      break;
  }
}

export const finish = (s: StageSummary, requiredApproved: number) => ({ ...s, completionPct: pct(requiredApproved, s.required) });

export { DOCUMENT_STATUS_COLOR, effectiveStatus };
