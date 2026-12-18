import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";

/** Columns safe to return to clients — never passwordHash. */
export const userPublicSelect = {
  id: true,
  email: true,
  username: true,
  fullName: true,
  jobTitle: true,
  phone: true,
  telegramChatId: true,
  isActive: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  updatedAt: true,
  department: { select: { id: true, code: true, name: true } },
  manager: { select: { id: true, fullName: true } },
  userRoles: { select: { role: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.UserSelect;

export type UserRow = Prisma.UserGetPayload<{ select: typeof userPublicSelect }>;

export const toUserDto = (u: UserRow) => {
  const { userRoles, ...rest } = u;
  return { ...rest, roles: userRoles.map((ur) => ur.role) };
};

export const userRepository = {
  async list(where: Prisma.UserWhereInput, opts: { skip: number; take: number; orderBy: Prisma.UserOrderByWithRelationInput[] }) {
    const fullWhere: Prisma.UserWhereInput = { AND: [{ deletedAt: null }, where] };
    const [rows, total] = await prisma.$transaction([
      prisma.user.findMany({ where: fullWhere, select: userPublicSelect, ...opts }),
      prisma.user.count({ where: fullWhere }),
    ]);
    return { rows, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.user.findFirst({ where: { id, deletedAt: null }, select: userPublicSelect });
  },

  async existsActive(id: string, db: Db = prisma) {
    return (await db.user.count({ where: { id, deletedAt: null } })) > 0;
  },

  async replaceRoles(userId: string, roleIds: string[], actorId: string, db: Db) {
    await db.userRole.deleteMany({ where: { userId } });
    if (roleIds.length) {
      await db.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, roleId, createdById: actorId })) });
    }
  },
};
