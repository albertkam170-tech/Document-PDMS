import "server-only";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { validationError } from "@/server/http/errors";
import { writeConfig } from "@/server/modules/config/config.service";

/*
 * Administration › System parameters.
 *
 * Only parameters listed here can be read or written through this screen,
 * each with a type, limits and the default the code falls back to. Email and
 * Telegram settings (including secrets) live on Notification settings and are
 * not listed; JOBS.WORKER_HEARTBEAT is written by the scheduler itself.
 *
 * Values are cached for up to 60 s per process (config.service), so a change
 * reaches a separate worker process within a minute.
 */

type Base = { key: string; group: string; label: string; description: string };
export type ParamDef =
  | (Base & { type: "int"; default: number; min: number; max: number; unit?: string })
  | (Base & { type: "bool"; default: boolean })
  | (Base & { type: "timezone"; default: string });

export const SYSTEM_PARAMETERS: ParamDef[] = [
  {
    key: "SECURITY.LOGIN_MAX_ATTEMPTS",
    group: "SECURITY",
    label: "Failed sign-ins before lock",
    description: "Wrong passwords in a row before the account is locked.",
    type: "int",
    default: 5,
    min: 3,
    max: 20,
  },
  {
    key: "SECURITY.LOGIN_LOCK_MINUTES",
    group: "SECURITY",
    label: "Lock duration",
    description: "How long a locked account stays locked. An administrator can unlock it earlier by resetting the password in Users.",
    type: "int",
    default: 15,
    min: 1,
    max: 1440,
    unit: "minutes",
  },
  {
    key: "STORAGE.MAX_UPLOAD_MB",
    group: "STORAGE",
    label: "Largest upload",
    description: "Upper limit for one file, for every document category. A category's own limit applies when it is lower.",
    type: "int",
    default: 50,
    min: 1,
    max: 500,
    unit: "MB",
  },
  {
    key: "DOCUMENT.PENDING_WINDOW_DAYS",
    group: "DOCUMENT",
    label: "Pending window",
    description: "A document that is not started becomes Pending this many days before its due date.",
    type: "int",
    default: 7,
    min: 0,
    max: 90,
    unit: "days",
  },
  {
    key: "WORKFLOW.ALLOW_SELF_APPROVAL",
    group: "WORKFLOW",
    label: "Allow self-approval",
    description: "When off, a submitter never approves their own submission: a level whose only approver is the submitter is skipped.",
    type: "bool",
    default: false,
  },
  {
    key: "GENERAL.TIMEZONE",
    group: "GENERAL",
    label: "Time zone",
    description: "Decides what \"today\" is for due dates, overdue status, reminders and reports.",
    type: "timezone",
    default: "Asia/Jakarta",
  },
  {
    key: "GENERAL.NOTIFICATION_MAX_RETRIES",
    group: "GENERAL",
    label: "Delivery attempts",
    description: "Email and Telegram attempts before a notification is marked Failed.",
    type: "int",
    default: 5,
    min: 1,
    max: 20,
  },
  {
    key: "JOBS.REMINDER_SCAN_MINUTES",
    group: "JOBS",
    label: "Reminder scan interval",
    description: "Minutes between checks for due dates, overdue items and SLA escalations.",
    type: "int",
    default: 15,
    min: 1,
    max: 1440,
    unit: "minutes",
  },
  {
    key: "JOBS.DELIVERY_POLL_SECONDS",
    group: "JOBS",
    label: "Delivery queue check",
    description: "Seconds between checks of the notification queue.",
    type: "int",
    default: 10,
    min: 2,
    max: 3600,
    unit: "seconds",
  },
];

export const GROUP_LABELS: Record<string, string> = {
  GENERAL: "General",
  SECURITY: "Sign-in security",
  STORAGE: "Files",
  DOCUMENT: "Documents",
  WORKFLOW: "Workflow",
  JOBS: "Background jobs",
};

const BY_KEY = new Map(SYSTEM_PARAMETERS.map((p) => [p.key, p]));

function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Parses a stored string; an invalid stored value counts as "not set". */
function parseStored(def: ParamDef, raw: string | null): number | boolean | string | null {
  if (raw == null) return null;
  if (def.type === "int") {
    const n = Number(raw);
    return Number.isInteger(n) ? n : null;
  }
  if (def.type === "bool") return raw === "true" || raw === "1";
  return isTimeZone(raw) ? raw : null;
}

/** Validates one incoming value and returns the string to store, or an error message. */
function normalize(def: ParamDef, value: string | number | boolean): { ok: string } | { error: string } {
  if (def.type === "int") {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    if (!Number.isInteger(n)) return { error: "Enter a whole number" };
    if (n < def.min || n > def.max) return { error: `Use a value from ${def.min} to ${def.max}` };
    return { ok: String(n) };
  }
  if (def.type === "bool") {
    if (typeof value === "boolean") return { ok: String(value) };
    if (value === "true" || value === "false") return { ok: value };
    return { error: "Use true or false" };
  }
  const tz = String(value).trim();
  return isTimeZone(tz) ? { ok: tz } : { error: "Unknown time zone" };
}

export const systemParameters = {
  async list() {
    const rows = await prisma.systemConfiguration.findMany({
      where: { key: { in: SYSTEM_PARAMETERS.map((p) => p.key) } },
      select: { key: true, value: true, updatedAt: true, updatedById: true },
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const editorIds = [...new Set(rows.map((r) => r.updatedById).filter((v): v is string => !!v))];
    const editors = new Map(
      (await prisma.user.findMany({ where: { id: { in: editorIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]),
    );
    const params = SYSTEM_PARAMETERS.map((def) => {
      const row = byKey.get(def.key);
      const stored = parseStored(def, row?.value ?? null);
      return {
        ...def,
        value: stored ?? def.default,
        isDefault: stored === null,
        updatedAt: row && stored !== null ? row.updatedAt : null,
        updatedBy: row?.updatedById && stored !== null ? (editors.get(row.updatedById) ?? null) : null,
      };
    });
    const groups = [...new Set(SYSTEM_PARAMETERS.map((p) => p.group))].map((g) => ({
      code: g,
      label: GROUP_LABELS[g] ?? g,
      params: params.filter((p) => p.group === g),
    }));
    return { groups, timeZones: Intl.supportedValuesOf("timeZone") };
  },

  /**
   * Saves the values sent (others are left alone). Everything is validated
   * first, so one bad value saves nothing. `null` returns a parameter to its
   * default. One audit row lists the changed keys with old and new values.
   */
  async update(values: Record<string, string | number | boolean | null>, actor: AuthUser, meta: RequestMeta) {
    const fieldErrors: Record<string, string[]> = {};
    const entries: { key: string; group: string; value: string | null; description: string }[] = [];
    for (const [key, value] of Object.entries(values)) {
      const def = BY_KEY.get(key);
      if (!def) {
        fieldErrors[key] = ["Not a parameter that can be changed here"];
        continue;
      }
      if (value === null) {
        entries.push({ key, group: def.group, value: null, description: def.description });
        continue;
      }
      const n = normalize(def, value);
      if ("error" in n) fieldErrors[key] = [n.error];
      else entries.push({ key, group: def.group, value: n.ok, description: def.description });
    }
    if (Object.keys(fieldErrors).length) throw validationError({ fieldErrors }, "Some values are not valid");
    if (!entries.length) return this.list();

    const current = await prisma.systemConfiguration.findMany({ where: { key: { in: entries.map((e) => e.key) } }, select: { key: true, value: true } });
    const was = new Map(current.map((c) => [c.key, c.value]));
    const changed = entries.filter((e) => (was.get(e.key) ?? null) !== e.value);
    if (changed.length) {
      await prisma.$transaction(async (tx) => {
        await writeConfig(tx, changed, actor.id);
        await audit(
          {
            action: "CONFIGURE",
            entityType: "SystemConfiguration",
            entityId: changed.length === 1 ? changed[0]!.key : null,
            before: Object.fromEntries(changed.map((e) => [e.key, was.get(e.key) ?? null])),
            after: Object.fromEntries(changed.map((e) => [e.key, e.value])),
          },
          meta,
          tx,
        );
      });
    }
    return this.list();
  },
};
