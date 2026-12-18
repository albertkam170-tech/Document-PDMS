import type { Prisma } from "@prisma/client";
import { forbidden, notFound } from "@/server/http/errors";
import type { Db } from "@/server/db/prisma";
import { SYSTEM_ADMIN_ROLE, type PermissionCode } from "./permissions";

/** One role-permission grant, possibly narrowed by scope (null = any). */
export type Grant = {
  code: string;
  departmentId: string | null;
  lifecycleStageId: string | null;
  documentCategoryId: string | null;
};

export type PermissionScope = {
  departmentId?: string | null;
  lifecycleStageId?: string | null;
  documentCategoryId?: string | null;
};

type Principal = { id: string; roles: string[]; grants: Grant[] };

const isAdmin = (u: Principal) => u.roles.includes(SYSTEM_ADMIN_ROLE);

const scopeMatches = (grantValue: string | null, wanted: string | null | undefined) =>
  grantValue === null || wanted === undefined || grantValue === wanted;

/**
 * True when the user holds `code`.
 * - Without a scope: any grant of that code counts (used for coarse route checks).
 * - With a scope: a grant counts only if each of its scope columns is NULL or
 *   equals the target's value (used once the target record is known).
 */
export function hasPermission(user: Principal, code: PermissionCode, scope?: PermissionScope): boolean {
  if (isAdmin(user)) return true;
  return user.grants.some(
    (g) =>
      g.code === code &&
      (!scope ||
        (scopeMatches(g.departmentId, scope.departmentId) &&
          scopeMatches(g.lifecycleStageId, scope.lifecycleStageId) &&
          scopeMatches(g.documentCategoryId, scope.documentCategoryId))),
  );
}

export function assertPermission(user: Principal, code: PermissionCode, scope?: PermissionScope) {
  if (!hasPermission(user, code, scope)) throw forbidden(`Missing permission ${code}`);
}

/** Prisma filter limiting projects to those the user may see. */
export function projectAccessWhere(user: Principal): Prisma.ProjectWhereInput {
  if (hasPermission(user, "project:view_all")) return { deletedAt: null };
  return {
    deletedAt: null,
    OR: [
      { sponsorId: user.id },
      { managerId: user.id },
      { members: { some: { userId: user.id, leftAt: null } } },
      // An approver assigned a workflow task in the project may read it (the
      // record under review and its history); role permissions still limit writes.
      { workflows: { some: { tasks: { some: { assigneeId: user.id } } } } },
    ],
  };
}

/**
 * Throws 404 when the project does not exist and 403 when the user has no
 * access to it. Every project-scoped service calls this before touching data.
 */
export async function assertProjectAccess(db: Db, user: Principal, projectId: string) {
  const project = await db.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true },
  });
  if (!project) throw notFound("Project");
  const visible = await db.project.count({ where: { AND: [{ id: projectId }, projectAccessWhere(user)] } });
  if (!visible) throw forbidden("You are not a member of this project");
}
