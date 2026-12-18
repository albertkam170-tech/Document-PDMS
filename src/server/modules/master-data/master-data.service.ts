import "server-only";
import { prisma } from "@/server/db/prisma";

/**
 * Read-only master data used by forms and filters. Administration CRUD for
 * these tables (lifecycle, categories, templates) arrives with the admin panel.
 */
export const masterDataService = {
  lifecycleStages() {
    return prisma.lifecycleStage.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, description: true, sequence: true, color: true },
      orderBy: { sequence: "asc" },
    });
  },

  documentCategories(params: URLSearchParams) {
    const stage = params.get("stage");
    return prisma.documentCategory.findMany({
      where: { isActive: true, deletedAt: null, ...(stage ? { lifecycleStage: { code: stage } } : {}) },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        sequence: true,
        isRequired: true,
        numberPrefix: true,
        allowedExtensions: true,
        maxFileSizeMb: true,
        lifecycleStage: { select: { id: true, code: true, name: true, sequence: true } },
      },
      orderBy: [{ lifecycleStage: { sequence: "asc" } }, { sequence: "asc" }],
    });
  },

  projectCategories() {
    return prisma.projectCategory.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true, description: true },
      orderBy: { name: "asc" },
    });
  },

  async projectTemplates() {
    const rows = await prisma.projectTemplate.findMany({
      where: { isActive: true, deletedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        category: { select: { id: true, name: true } },
        _count: { select: { documents: true } },
      },
      orderBy: { name: "asc" },
    });
    return rows.map(({ _count, ...t }) => ({ ...t, documentCount: _count.documents }));
  },

  /** People picker: active users, minimal fields, for any signed-in user. */
  users(params: URLSearchParams) {
    const q = params.get("q")?.trim().slice(0, 100);
    const term = q ? { contains: q, mode: "insensitive" as const } : undefined;
    return prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...(term ? { OR: [{ fullName: term }, { email: term }, { username: term }] } : {}),
      },
      select: { id: true, fullName: true, email: true, department: { select: { id: true, name: true } } },
      orderBy: { fullName: "asc" },
      take: 50,
    });
  },

  departments() {
    return prisma.department.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
    });
  },
};
