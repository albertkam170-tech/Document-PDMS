import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/password";
import { revokeAllSessions, type AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, notFound } from "@/server/http/errors";
import { boolParam, pageMeta, parseListQuery } from "@/server/http/pagination";
import { USER_SORTABLE, type CreateUserInput, type UpdateUserInput } from "./user.schema";
import { toUserDto, userRepository } from "./user.repository";

async function assertReferences(db: Db, input: { departmentId?: string | null; managerId?: string | null; roleIds?: string[] }, selfId?: string) {
  if (input.departmentId) {
    const ok = await db.department.count({ where: { id: input.departmentId, deletedAt: null } });
    if (!ok) throw badRequest("Department does not exist");
  }
  if (input.managerId) {
    if (input.managerId === selfId) throw badRequest("A user cannot be their own manager");
    if (!(await userRepository.existsActive(input.managerId, db))) throw badRequest("Manager does not exist");
  }
  if (input.roleIds?.length) {
    const unique = [...new Set(input.roleIds)];
    const found = await db.role.count({ where: { id: { in: unique }, deletedAt: null } });
    if (found !== unique.length) throw badRequest("One or more roles do not exist");
  }
}

async function assertUniqueIdentity(db: Db, email?: string, username?: string, exceptId?: string) {
  const or: Prisma.UserWhereInput[] = [];
  if (email) or.push({ email });
  if (username) or.push({ username });
  if (!or.length) return;
  const clash = await db.user.findFirst({
    where: { OR: or, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { email: true, username: true },
  });
  if (clash) {
    throw conflict(clash.email === email ? "Email is already registered" : "Username is already taken", {
      field: clash.email === email ? "email" : "username",
    });
  }
}

export const userService = {
  async list(params: URLSearchParams) {
    const q = parseListQuery(params, { sortable: USER_SORTABLE, defaultSort: { fullName: "asc" } });
    const where: Prisma.UserWhereInput = {};
    const and: Prisma.UserWhereInput[] = [];
    if (q.q) {
      // PostgreSQL LIKE is case-sensitive; "insensitive" makes Prisma use ILIKE.
      const term = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ fullName: term }, { email: term }, { username: term }] });
    }
    const departmentId = params.get("departmentId");
    if (departmentId) and.push({ departmentId });
    const roleId = params.get("roleId");
    if (roleId) and.push({ userRoles: { some: { roleId } } });
    const isActive = boolParam(params, "isActive");
    if (isActive !== undefined) and.push({ isActive });
    if (and.length) where.AND = and;

    const { rows, total } = await userRepository.list(where, { skip: q.skip, take: q.take, orderBy: q.orderBy });
    return { data: rows.map(toUserDto), meta: pageMeta(q, total) };
  },

  async get(id: string) {
    const row = await userRepository.findById(id);
    if (!row) throw notFound("User");
    return toUserDto(row);
  },

  async create(input: CreateUserInput, actor: AuthUser, meta: RequestMeta) {
    const { password, roleIds = [], ...fields } = input;
    const passwordHash = await hashPassword(password);
    return prisma.$transaction(async (tx) => {
      await assertUniqueIdentity(tx, fields.email, fields.username);
      await assertReferences(tx, { ...fields, roleIds });
      const user = await tx.user.create({
        data: {
          ...fields,
          isActive: fields.isActive ?? true,
          passwordHash,
          passwordChangedAt: new Date(),
          createdById: actor.id,
          updatedById: actor.id,
        },
        select: { id: true },
      });
      await userRepository.replaceRoles(user.id, [...new Set(roleIds)], actor.id, tx);
      const dto = toUserDto((await userRepository.findById(user.id, tx))!);
      await audit({ action: "CREATE", entityType: "User", entityId: user.id, after: dto }, meta, tx);
      return dto;
    });
  },

  async update(id: string, input: UpdateUserInput, actor: AuthUser, meta: RequestMeta) {
    const { password, roleIds, ...fields } = input;
    const passwordHash = password ? await hashPassword(password) : undefined;

    const result = await prisma.$transaction(async (tx) => {
      const before = await userRepository.findById(id, tx);
      if (!before) throw notFound("User");
      if (id === actor.id && fields.isActive === false) throw badRequest("You cannot deactivate your own account");
      await assertUniqueIdentity(tx, fields.email, fields.username, id);
      await assertReferences(tx, { ...fields, roleIds }, id);

      await tx.user.update({
        where: { id },
        data: {
          ...fields,
          ...(passwordHash ? { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } : {}),
          updatedById: actor.id,
        },
      });
      if (roleIds) await userRepository.replaceRoles(id, [...new Set(roleIds)], actor.id, tx);

      const after = toUserDto((await userRepository.findById(id, tx))!);
      await audit({ action: "UPDATE", entityType: "User", entityId: id, before: toUserDto(before), after }, meta, tx);
      return after;
    });

    // Deactivation or a password reset ends the user's existing sessions.
    if (fields.isActive === false || passwordHash) await revokeAllSessions(id);
    return result;
  },

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    if (id === actor.id) throw badRequest("You cannot delete your own account");
    await prisma.$transaction(async (tx) => {
      const before = await userRepository.findById(id, tx);
      if (!before) throw notFound("User");
      await tx.user.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "User", entityId: id, before: toUserDto(before) }, meta, tx);
    });
    await revokeAllSessions(id);
  },
};
