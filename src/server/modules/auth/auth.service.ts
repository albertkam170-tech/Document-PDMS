import "server-only";
import { prisma } from "@/server/db/prisma";
import { dummyHash, hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession, loadAuthUser, revokeAllSessions, revokeSession, type AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { AppError, locked, unauthenticated, validationError } from "@/server/http/errors";
import { CONFIG_KEYS, getConfigNumber } from "@/server/modules/config/config.service";
import type { ChangePasswordInput, LoginInput } from "./auth.schema";

const invalidCredentials = () => unauthenticated("Invalid email/username or password", "INVALID_CREDENTIALS");

async function recordAttempt(identifier: string, userId: string | null, success: boolean, reason: string | null, meta: RequestMeta) {
  await prisma.loginHistory.create({
    data: {
      identifier: identifier.slice(0, 200),
      userId,
      success,
      reason,
      ipAddress: meta.ip,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
    },
  });
}

export async function login(input: LoginInput, meta: RequestMeta) {
  const identifier = input.identifier.trim().toLowerCase();
  const [maxAttempts, lockMinutes] = await Promise.all([
    getConfigNumber(CONFIG_KEYS.loginMaxAttempts, 5),
    getConfigNumber(CONFIG_KEYS.loginLockMinutes, 15),
  ]);

  const user = await prisma.user.findFirst({
    where: { deletedAt: null, OR: [{ email: identifier }, { username: identifier }] },
    select: { id: true, passwordHash: true, isActive: true, failedLoginCount: true, lockedUntil: true },
  });

  if (!user || !user.passwordHash || !user.isActive) {
    await verifyPassword(input.password, await dummyHash()); // equal timing
    await recordAttempt(identifier, user?.id ?? null, false, !user ? "UNKNOWN_USER" : !user.isActive ? "INACTIVE" : "NO_PASSWORD", meta);
    throw invalidCredentials();
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await recordAttempt(identifier, user.id, false, "LOCKED", meta);
    throw locked(`Account locked until ${user.lockedUntil.toISOString()} after too many failed attempts`);
  }

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    const failed = user.failedLoginCount + 1;
    const lockNow = failed >= maxAttempts;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: lockNow ? 0 : failed,
        lockedUntil: lockNow ? new Date(Date.now() + lockMinutes * 60_000) : null,
      },
    });
    await recordAttempt(identifier, user.id, false, lockNow ? "BAD_PASSWORD_LOCKED" : "BAD_PASSWORD", meta);
    await audit({ action: "LOGIN_FAILED", entityType: "User", entityId: user.id }, { ...meta, userId: user.id });
    throw invalidCredentials();
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  const session = await createSession(user.id, meta);
  await recordAttempt(identifier, user.id, true, null, meta);
  await audit({ action: "LOGIN", entityType: "Session", entityId: session.sessionId }, { ...meta, userId: user.id });

  const authUser = await loadAuthUser(user.id, session.sessionId);
  if (!authUser) throw new AppError(500, "INTERNAL_ERROR", "User could not be loaded after login");
  return { session, user: authUser };
}

export async function logout(user: AuthUser, meta: RequestMeta) {
  await revokeSession(user.sessionId);
  await audit({ action: "LOGOUT", entityType: "Session", entityId: user.sessionId }, meta);
}

export async function changePassword(user: AuthUser, input: ChangePasswordInput, meta: RequestMeta) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!row.passwordHash || !(await verifyPassword(input.currentPassword, row.passwordHash))) {
    throw validationError({ fieldErrors: { currentPassword: ["Current password is incorrect"] } });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: new Date(), updatedById: user.id },
  });
  // Sign out every other device; keep the current session.
  await revokeAllSessions(user.id, user.sessionId);
  await audit({ action: "PASSWORD_CHANGE", entityType: "User", entityId: user.id }, meta);
}

/** Shape returned to the browser by /auth/login and /auth/me. */
export const toMeDto = (u: AuthUser) => ({
  user: {
    id: u.id,
    email: u.email,
    username: u.username,
    fullName: u.fullName,
    departmentId: u.departmentId,
    roles: u.roles,
  },
  permissions: u.permissions,
});
