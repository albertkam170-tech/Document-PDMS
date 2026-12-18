import { daysBetween, dayOf } from "@/server/domain/dates";

/**
 * Schedule figures from WBS tasks. Only leaf tasks count (a parent's work is
 * its children), weighted by `weight`; cancelled tasks are ignored.
 *  - actualPct:  Σ progress × weight / Σ weight
 *  - plannedPct: share of the planned work that should be done by today,
 *                assuming linear progress between planned start and end
 *  - spi:        actual ÷ planned (schedule performance index), null when nothing is planned yet
 */
type TaskLike = {
  id: string;
  parentId: string | null;
  status: string;
  weight: unknown;
  progressPct: unknown;
  plannedStart: Date | string | null;
  plannedEnd: Date | string | null;
};

const asDay = (d: Date | string | null) => (d === null ? null : typeof d === "string" ? d.slice(0, 10) : dayOf(d));

export function plannedFraction(start: string | null, end: string | null, today: string) {
  if (!start || !end) return 0;
  if (today < start) return 0;
  if (today >= end) return 1;
  const span = daysBetween(start, end) + 1;
  return Math.min(1, (daysBetween(start, today) + 1) / span);
}

export function scheduleProgress(tasks: TaskLike[], today: string) {
  const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const leaves = tasks.filter((t) => !parents.has(t.id) && t.status !== "CANCELLED");
  let w = 0;
  let actual = 0;
  let planned = 0;
  for (const t of leaves) {
    const weight = Number(t.weight) || 0;
    w += weight;
    actual += (Number(t.progressPct) / 100) * weight;
    planned += plannedFraction(asDay(t.plannedStart), asDay(t.plannedEnd), today) * weight;
  }
  const round = (n: number) => Math.round(n * 10) / 10;
  const actualPct = w ? round((actual / w) * 100) : 0;
  const plannedPct = w ? round((planned / w) * 100) : 0;
  return {
    taskCount: leaves.length,
    actualPct,
    plannedPct,
    spi: plannedPct > 0 ? Math.round((actualPct / plannedPct) * 100) / 100 : null,
  };
}

/** Natural WBS order: 1, 1.2, 1.10, 2 (not 1, 1.10, 1.2). */
export function compareWbs(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? -1;
    const y = pb[i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}
