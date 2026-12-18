import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuditAction } from "@/server/domain/constants";

/** Request metadata carried into audit rows. */
export type RequestMeta = { userId?: string | null; ip: string | null; userAgent: string | null; requestId: string };

// Keys never written to the audit trail. Secret configuration values are
// masked by the configuration service before they reach audit().
const REDACT = new Set(["passwordHash", "password", "newPassword", "currentPassword", "token", "secret"]);

/**
 * Converts a value into plain JSON for a JSONB column: redacts secrets, turns
 * BigInt into numbers and Decimal/Date into strings. Returns undefined (column
 * stays NULL) when there is nothing to store.
 */
function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const text = JSON.stringify(value, (key, v) => {
    if (REDACT.has(key) && v !== null && v !== undefined) return "[REDACTED]";
    if (typeof v === "bigint") return Number(v);
    return v;
  });
  return JSON.parse(text) as Prisma.InputJsonValue;
}

/**
 * Writes one audit row. Pass `db` = the transaction client so the audit row
 * commits or rolls back together with the change it describes.
 */
export async function audit(
  entry: {
    action: AuditAction;
    entityType: string;
    entityId?: string | null;
    projectId?: string | null;
    before?: unknown;
    after?: unknown;
  },
  meta: RequestMeta,
  db: Db = prisma,
) {
  await db.auditLog.create({
    data: {
      userId: meta.userId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      projectId: entry.projectId ?? null,
      beforeJson: toJson(entry.before),
      afterJson: toJson(entry.after),
      ipAddress: meta.ip,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
      requestId: meta.requestId,
    },
  });
}
