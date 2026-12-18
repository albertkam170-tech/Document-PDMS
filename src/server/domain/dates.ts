import { DOCUMENT_STATUSES, type DocumentStatus } from "./constants";

/**
 * Date helpers. Due dates are PostgreSQL DATE columns; Prisma returns them as
 * a JS Date at 00:00 UTC of that calendar day, so the calendar day is
 * `toISOString().slice(0, 10)`. "Today" is the calendar day in the configured
 * business time zone (GENERAL.TIMEZONE, default Asia/Jakarta), never the
 * server's UTC day.
 */

export function todayIn(timeZone: string, now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Whole days from `from` to `to` (YYYY-MM-DD strings). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Parses "YYYY-MM-DD" into the Date Prisma expects for a DATE column. */
export const parseDay = (s: string) => new Date(`${s}T00:00:00.000Z`);

export const addDays = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));

const DONE: DocumentStatus[] = ["APPROVED", "ARCHIVED"];
const IN_REVIEW: DocumentStatus[] = ["SUBMITTED", "UNDER_REVIEW"];

/**
 * Status shown to users. The stored status changes on user actions; OVERDUE
 * and PENDING also depend on today's date, so they are derived here (the
 * phase 4 reminder job will also persist them for reporting).
 *  - past due and not approved/archived/in review  → OVERDUE
 *  - not started and due within `pendingWindowDays` → PENDING
 */
export function effectiveStatus(
  doc: { status: string; dueDate: Date | null },
  today: string,
  pendingWindowDays = 7,
): DocumentStatus {
  const status = (DOCUMENT_STATUSES as readonly string[]).includes(doc.status) ? (doc.status as DocumentStatus) : "NOT_STARTED";
  if (!doc.dueDate || DONE.includes(status)) return status;
  const due = dayOf(doc.dueDate);
  if (due < today && !IN_REVIEW.includes(status)) return "OVERDUE";
  if (status === "NOT_STARTED" && daysBetween(today, due) <= pendingWindowDays) return "PENDING";
  return status;
}
