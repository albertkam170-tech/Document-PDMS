import "server-only";
import { prisma } from "@/server/db/prisma";
import { env } from "@/server/config/env";
import type { Grant } from "@/server/rbac/authorize";
import { SESSION_COOKIE, signSessionToken, verifySessionToken } from "./token";

export type AuthUser = {
  id: string;
  email: string;
  username: string;
  fullName: string;
  departmentId: string | null;
  managerId: string | null;
  roles: string[];
  grants: Grant[];
  permissions: string[];
  sessionId: string;
  /** Set when the session was extended during this request; apiHandler writes the new cookie. */
  renewed?: { token: string; expiresAt: Date };
};

const ttlMs = () => env().SESSION_TTL_HOURS * 60 * 60 * 1000;
const LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export async function createSession(userId: string, meta: { ip: string | null; userAgent: string | null }) {
  const expiresAt = new Date(Date.now() + ttlMs());
  const session = await prisma.session.create({
    data: { userId, expiresAt, ipAddress: meta.ip, userAgent: meta.userAgent?.slice(0, 500) },
  });
  const token = await signSessionToken({ sid: session.id, sub: userId }, expiresAt);
  return { sessionId: session.id, token, expiresAt };
}

export async function revokeSession(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

/** Loads the user, roles and grants behind a session id. */
export async function loadAuthUser(userId: string, sessionId: string): Promise<AuthUser | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, isActive: true, deletedAt: null },
    select: {
      id: true,
      email: true,
      username: true,
      fullName: true,
      departmentId: true,
      managerId: true,
      userRoles: {
        where: { role: { deletedAt: null } },
        select: {
          role: {
            select: {
              code: true,
              rolePermissions: {
                select: {
                  departmentId: true,
                  lifecycleStageId: true,
                  documentCategoryId: true,
                  permission: { select: { code: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!user) return null;

  const roles = user.userRoles.map((ur) => ur.role.code);
  const grants: Grant[] = user.userRoles.flatMap((ur) =>
    ur.role.rolePermissions.map((rp) => ({
      code: rp.permission.code,
      departmentId: rp.departmentId,
      lifecycleStageId: rp.lifecycleStageId,
      documentCategoryId: rp.documentCategoryId,
    })),
  );
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    fullName: user.fullName,
    departmentId: user.departmentId,
    managerId: user.managerId,
    roles,
    grants,
    permissions: [...new Set(grants.map((g) => g.code))].sort(),
    sessionId,
  };
}

/**
 * Resolves the authenticated user from the request cookie.
 * Checks the JWT signature, then the Sessions row (revocation, expiry),
 * then the user (active, not deleted). Extends the session when more than
 * half of its lifetime has passed (sliding expiry).
 */
export async function getSessionUser(cookieValue: string | undefined): Promise<AuthUser | null> {
  const claims = await verifySessionToken(cookieValue);
  if (!claims) return null;

  const session = await prisma.session.findUnique({ where: { id: claims.sid } });
  const now = Date.now();
  if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt.getTime() <= now) return null;

  const user = await loadAuthUser(session.userId, session.id);
  if (!user) return null;

  const remaining = session.expiresAt.getTime() - now;
  const needsRenewal = remaining < ttlMs() / 2;
  const needsTouch = now - session.lastSeenAt.getTime() > LAST_SEEN_WRITE_INTERVAL_MS;

  if (needsRenewal) {
    const expiresAt = new Date(now + ttlMs());
    await prisma.session.update({ where: { id: session.id }, data: { expiresAt, lastSeenAt: new Date(now) } });
    user.renewed = { token: await signSessionToken({ sid: session.id, sub: user.id }, expiresAt), expiresAt };
  } else if (needsTouch) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
  }
  return user;
}

export { SESSION_COOKIE };
