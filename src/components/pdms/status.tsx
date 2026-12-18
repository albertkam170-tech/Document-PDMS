import { Badge } from "@/components/ui/card";
import { cn, humanize } from "@/lib/utils";
import type { Tone } from "./types";

/** Document status colours (spec §14): green approved, blue submitted, yellow pending, red overdue, gray not started, orange revision. */
export const DOC_TONE: Record<string, Tone> = {
  NOT_STARTED: "gray",
  PENDING: "yellow",
  DRAFT: "yellow",
  SUBMITTED: "blue",
  UNDER_REVIEW: "blue",
  REVISION_REQUIRED: "orange",
  APPROVED: "green",
  REJECTED: "red",
  OVERDUE: "red",
  ARCHIVED: "gray",
};

export const DOCUMENT_STATUSES = Object.keys(DOC_TONE);

const PROJECT_TONE: Record<string, Tone> = {
  PLANNING: "gray",
  ACTIVE: "blue",
  ON_HOLD: "yellow",
  COMPLETED: "green",
  CANCELLED: "red",
  ARCHIVED: "gray",
};
export const PROJECT_STATUSES = Object.keys(PROJECT_TONE);

const STAGE_TONE: Record<string, Tone> = {
  NOT_STARTED: "gray",
  IN_PROGRESS: "blue",
  PENDING_APPROVAL: "yellow",
  APPROVED: "green",
  CLOSED: "gray",
};
export const STAGE_STATUSES = Object.keys(STAGE_TONE);

const HEALTH_TONE: Record<string, Tone> = { GREEN: "green", AMBER: "yellow", RED: "red" };
export const HEALTH = Object.keys(HEALTH_TONE);

const PRIORITY_TONE: Record<string, Tone> = { LOW: "gray", MEDIUM: "blue", HIGH: "orange", CRITICAL: "red" };
export const PRIORITIES = Object.keys(PRIORITY_TONE);

export const DocStatus = ({ status }: { status: string }) => <Badge tone={DOC_TONE[status] ?? "gray"}>{humanize(status)}</Badge>;
export const ProjectStatus = ({ status }: { status: string }) => <Badge tone={PROJECT_TONE[status] ?? "gray"}>{humanize(status)}</Badge>;
export const StageStatus = ({ status }: { status: string }) => <Badge tone={STAGE_TONE[status] ?? "gray"}>{humanize(status)}</Badge>;
export const Priority = ({ value }: { value: string }) => <Badge tone={PRIORITY_TONE[value] ?? "gray"}>{humanize(value)}</Badge>;

export function Health({ value }: { value: string }) {
  const dot = { GREEN: "bg-green-600", AMBER: "bg-yellow-500", RED: "bg-red-600" }[value] ?? "bg-slate-400";
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className={cn("size-2.5 rounded-full", dot)} aria-hidden />
      {humanize(value)}
    </span>
  );
}

/** Completion bar with the percentage as text (the bar alone is not the only cue). */
export function Progress({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-green-600" style={{ width: `${v}%` }} />
      </div>
      <span className="w-12 text-right text-sm tabular-nums">{v.toFixed(0)}%</span>
    </div>
  );
}
