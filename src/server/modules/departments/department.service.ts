import "server-only";
import { partialUpdate } from "@/server/modules/common/schema";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, invalidState, notFound } from "@/server/http/errors";

const uuid = z.string().uuid();

export const createDepartmentSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(30)
    .regex(/^[A-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional().nullable(),
  parentId: uuid.optional().nullable(),
  managerId: uuid.optional().nullable(),
  isActive: z.boolean().optional(),
});
// The code is fixed once created: workflow conditions refer to it (project.departmentCode).
export const updateDepartmentSchema = partialUpdate(createDepartmentSchema.omit({ code: true }));
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

const select = {
  id: true,
  code: true,
  name: true,
  description: true,
  isActive: true,
  parentId: true,
  parent: { select: { id: true, name: true } },
  manager: { select: { id: true, fullName: true } },
  _count: { select: { users: { where: { deletedAt: null } }, children: { where: { deletedAt: null } } } },
  createdAt: true,
  updatedAt: true,
} as const;

async function find(id: string) {
  const d = await prisma.department.findFirst({ where: { id, deletedAt: null }, select });
  if (!d) throw notFound("Department");
  return d;
}

/** Refuses a parent that is the department itself or one of its descendants. */
async function assertNoCycle(id: string, parentId: string) {
  let cursor: string | null = parentId;
  for (let depth = 0; cursor && depth < 50; depth++) {
    if (cursor === id) throw badRequest("A department cannot be placed under itself or its sub-department");
    const next: { parentId: string | null } | null = await prisma.department.findUnique({
      where: { id: cursor },
      select: { parentId: true },
    });
    cursor = next?.parentId ?? null;
  }
}

async function assertRefs(input: UpdateDepartmentInput) {
  if (input.parentId && !(await prisma.department.count({ where: { id: input.parentId, deletedAt: null } }))) {
    throw badRequest("Parent department does not exist");
  }
  if (input.managerId && !(await prisma.user.count({ where: { id: input.managerId, deletedAt: null } }))) {
    throw badRequest("Manager does not exist");
  }
}

export const departmentService = {
  list: () => prisma.department.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select }),

  get: find,

  async create(input: CreateDepartmentInput, actor: AuthUser, meta: RequestMeta) {
    if (await prisma.department.count({ where: { code: input.code } })) {
      throw conflict(`Department code ${input.code} already exists`, { field: "code" });
    }
    await assertRefs(input);
    const d = await prisma.$transaction(async (tx) => {
      const row = await tx.department.create({ data: { ...input, createdById: actor.id, updatedById: actor.id } });
      await audit({ action: "CREATE", entityType: "Department", entityId: row.id, after: row }, meta, tx);
      return row;
    });
    return find(d.id);
  },

  async update(id: string, input: UpdateDepartmentInput, actor: AuthUser, meta: RequestMeta) {
    const before = await find(id);
    await assertRefs(input);
    if (input.parentId) await assertNoCycle(id, input.parentId);
    await prisma.$transaction(async (tx) => {
      const after = await tx.department.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "Department", entityId: id, before, after }, meta, tx);
    });
    return find(id);
  },

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const d = await find(id);
    if (d._count.users > 0) throw invalidState("Move the department's users elsewhere before deleting it");
    if (d._count.children > 0) throw invalidState("Delete or move sub-departments first");
    await prisma.$transaction(async (tx) => {
      await tx.department.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "Department", entityId: id, before: d }, meta, tx);
    });
  },
};
