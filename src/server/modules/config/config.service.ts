import "server-only";
import { prisma } from "@/server/db/prisma";
import type { Tx } from "@/server/db/prisma";
import { decryptSecret, encryptSecret } from "@/server/security/crypto";

/**
 * Typed reads of SystemConfigurations with code defaults. Values are cached for
 * 60 s per process so hot paths (login, reminders) do not query on every call.
 * Full CRUD for administrators arrives with Administration › System parameters.
 */
const TTL_MS = 60_000;
const cache = new Map<string, { value: string | null; at: number }>();

async function raw(key: string): Promise<string | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const row = await prisma.systemConfiguration.findUnique({ where: { key } });
  const value = row?.value == null ? null : row.isSecret ? decryptSecret(row.value) : row.value;
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function getConfigNumber(key: string, fallback: number): Promise<number> {
  const v = await raw(key);
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export async function getConfigString(key: string, fallback: string): Promise<string> {
  return (await raw(key)) ?? fallback;
}

export async function getConfigBool(key: string, fallback: boolean): Promise<boolean> {
  const v = await raw(key);
  return v == null ? fallback : v === "true" || v === "1";
}

export const invalidateConfigCache = (key?: string) => (key ? cache.delete(key) : cache.clear());

export const CONFIG_KEYS = {
  loginMaxAttempts: "SECURITY.LOGIN_MAX_ATTEMPTS",
  loginLockMinutes: "SECURITY.LOGIN_LOCK_MINUTES",
} as const;

/**
 * Writes configuration values in one transaction (caller supplies it).
 * Secret values are encrypted before they are stored; `null` clears a value.
 */
export async function writeConfig(
  tx: Tx,
  entries: { key: string; group: string; value: string | null; secret?: boolean; description?: string }[],
  actorId: string | null,
) {
  for (const e of entries) {
    const value = e.value == null ? null : e.secret ? encryptSecret(e.value) : e.value;
    await tx.systemConfiguration.upsert({
      where: { key: e.key },
      update: { value, isSecret: !!e.secret, updatedById: actorId },
      create: { key: e.key, group: e.group, value, isSecret: !!e.secret, description: e.description ?? null, createdById: actorId, updatedById: actorId },
    });
    cache.delete(e.key);
  }
}

/** Raw read without the cache, for settings screens that must show the stored state. */
export async function readConfigFresh(keys: string[]) {
  const rows = await prisma.systemConfiguration.findMany({ where: { key: { in: keys } } });
  return new Map(rows.map((r) => [r.key, r.value == null ? null : r.isSecret ? decryptSecret(r.value) : r.value]));
}
