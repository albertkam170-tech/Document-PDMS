import "server-only";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, invalidState, notFound } from "@/server/http/errors";
import { isPermissionCode } from "@/server/rbac/permissions";
import type { CreateRoleInput, SetRolePermissionsInput, UpdateRoleInput } from "./role.schema";

const roleDetailSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  rolePermissions: {
    select: {
      id: true,
      departmentId: true,
      lifecycleStageId: true,
      documentCategoryId: true,
      permission: { select: { code: true, module: true, action: true } },
    },
  },
  _count: { select: { userRoles: true } },
} as const;

async function findRole(id: string) {
  const role = await prisma.role.findFirst({ where: { id, deletedAt: null }, select: roleDetailSelect });
  if (!role) throw notFound("Role");
  return role;
}

const toRoleDto = (r: Awaited<ReturnType<typeof findRole>>) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  description: r.description,
  isSystem: r.isSystem,
  userCount: r._count.userRoles,
  grants: r.rolePermissions.map((rp) => ({
    id: rp.id,
    permissionCode: rp.permission.code,
    departmentId: rp.departmentId,
    lifecycleStageId: rp.lifecycleStageId,
    documentCategoryId: rp.documentCategoryId,
  })),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

export const roleService = {
  async list() {
    const roles = await prisma.role.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        isSystem: true,
        _count: { select: { userRoles: true, rolePermissions: true } },
      },
    });
    return roles.map(({ _count, ...r }) => ({ ...r, userCount: _count.userRoles, grantCount: _count.rolePermissions }));
  },

  async get(id: string) {
    return toRoleDto(await findRole(id));
  },

  async create(input: CreateRoleInput, actor: AuthUser, meta: RequestMeta) {
    const exists = await prisma.role.count({ where: { code: input.code } });
    if (exists) throw conflict(`Role code ${input.code} already exists`, { field: "code" });
    const role = await prisma.$transaction(async (tx) => {
      const r = await tx.role.create({ data: { ...input, createdById: actor.id, updatedById: actor.id } });
      await audit({ action: "CREATE", entityType: "Role", entityId: r.id, after: r }, meta, tx);
      return r;
    });
    return this.get(role.id);
  },

  async update(id: string, input: UpdateRoleInput, actor: AuthUser, meta: RequestMeta) {
    const before = await findRole(id);
    await prisma.$transaction(async (tx) => {
      const after = await tx.role.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "Role", entityId: id, before: toRoleDto(before), after }, meta, tx);
    });
    return this.get(id);
  },

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const role = await findRole(id);
    if (role.isSystem) throw invalidState("System roles cannot be deleted");
    if (role._count.userRoles > 0) throw invalidState("Remove this role from all users before deleting it");
    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.role.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "Role", entityId: id, before: toRoleDto(role) }, meta, tx);
    });
  },

  /** Replaces all grants of a role in one transaction. */
  async setPermissions(id: string, input: SetRolePermissionsInput, actor: AuthUser, meta: RequestMeta) {
    const before = toRoleDto(await findRole(id));

    const unknown = input.grants.map((g) => g.permissionCode).filter((c) => !isPermissionCode(c));
    if (unknown.length) throw badRequest(`Unknown permission codes: ${[...new Set(unknown)].join(", ")}`);

    const codes = [...new Set(input.grants.map((g) => g.permissionCode))];
    const perms = await prisma.permission.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } });
    const idByCode = new Map(perms.map((p) => [p.code, p.id]));
    const missing = codes.filter((c) => !idByCode.has(c));
    if (missing.length) throw invalidState(`Permissions not seeded in database: ${missing.join(", ")}. Run the seed.`);

    // Deduplicate identical grants.
    const seen = new Set<string>();
    const rows = input.grants
      .map((g) => ({
        roleId: id,
        permissionId: idByCode.get(g.permissionCode)!,
        departmentId: g.departmentId ?? null,
        lifecycleStageId: g.lifecycleStageId ?? null,
        documentCategoryId: g.documentCategoryId ?? null,
        createdById: actor.id,
      }))
      .filter((r) => {
        const k = [r.permissionId, r.departmentId, r.lifecycleStageId, r.documentCategoryId].join("|");
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });

    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (rows.length) await tx.rolePermission.createMany({ data: rows });
      await tx.role.update({ where: { id }, data: { updatedById: actor.id } });
      await audit({ action: "CONFIGURE", entityType: "RolePermissions", entityId: id, before: before.grants, after: input.grants }, meta, tx);
    });
    return this.get(id);
  },

  async permissionCatalog() {
    return prisma.permission.findMany({
      orderBy: [{ module: "asc" }, { action: "asc" }],
      select: { id: true, code: true, module: true, action: true, description: true },
    });
  },
};
