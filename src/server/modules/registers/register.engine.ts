import "server-only";
import type { ZodTypeAny } from "zod";
import { prisma, type Db, type Tx } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, invalidState, notFound } from "@/server/http/errors";
import { csvParam, pageMeta, parseListQuery, type SortSpec } from "@/server/http/pagination";
import { assertPermission, assertProjectAccess } from "@/server/rbac/authorize";
import type { PermissionCode } from "@/server/rbac/permissions";
import { dayOf } from "@/server/domain/dates";
import { statusContext } from "@/server/modules/documents/document-stats";

/**
 * Generic engine for the project registers (WBS, milestones, RTM, budget,
 * costs, risks, issues, change requests, decisions, status reports, lessons
 * learned). Each register is declared once in register.definitions.ts:
 * schemas, permissions, which references to validate and which fields to
 * derive. The engine supplies project access checks, validation, scoped
 * listing, code numbering, soft delete and audit rows in one transaction.
 */

type Row = Record<string, unknown> & { id: string };
type Args = Record<string, unknown>;

/** The subset of a Prisma model delegate the engine uses. */
export type Delegate = {
  findMany(args: Args): Promise<Row[]>;
  findFirst(args: Args): Promise<Row | null>;
  count(args: Args): Promise<number>;
  create(args: Args): Promise<Row>;
  update(args: Args): Promise<Row>;
  delete(args: Args): Promise<Row>;
};

export type RefKind = "user" | "task" | "document" | "budget" | "changeRequest" | "stage";

export type RegisterCtx = { tx: Tx; projectId: string; actor: AuthUser; today: string; isCreate: boolean };

export type RegisterDef = {
  slug: string;
  entityType: string;
  label: string;
  model: (db: Db) => Delegate;
  perm: { view: PermissionCode; create: PermissionCode; edit: PermissionCode; delete: PermissionCode };
  createSchema: ZodTypeAny;
  updateSchema: ZodTypeAny;
  include?: Args;
  sortable: readonly string[];
  defaultSort: SortSpec<string>[];
  /** Text columns searched by `q` (case-insensitive). */
  search?: string[];
  /** Columns filterable by `?column=value` (comma list allowed). */
  filters?: string[];
  /** DATE columns, returned as YYYY-MM-DD. */
  dates?: string[];
  /** Auto-number `code` as PREFIX-001 when the client leaves it empty. */
  codePrefix?: string;
  /** Foreign keys checked to exist (and to belong to the same project). */
  refs?: Record<string, RefKind>;
  /** Hard delete instead of soft delete (no deletedAt column). */
  hardDelete?: boolean;
  /** Return every row (no paging) — for registers rendered as a whole, like the WBS. */
  unpaged?: boolean;
  /** Adds derived values / enforces rules; gets the previous row on update. */
  prepare?: (data: Args, ctx: RegisterCtx, before: Row | null) => Promise<Args> | Args;
  beforeDelete?: (row: Row, ctx: RegisterCtx) => Promise<void>;
  /** Sorts or decorates a full list (e.g. natural WBS order). */
  arrange?: (rows: Row[]) => Row[];
};

const REF_CHECK: Record<RefKind, (db: Db, id: string, projectId: string) => Promise<number>> = {
  user: (db, id) => db.user.count({ where: { id, isActive: true, deletedAt: null } }),
  task: (db, id, projectId) => db.projectTask.count({ where: { id, projectId, deletedAt: null } }),
  document: (db, id, projectId) => db.projectDocument.count({ where: { id, projectId, deletedAt: null } }),
  budget: (db, id, projectId) => db.projectBudget.count({ where: { id, projectId, deletedAt: null } }),
  changeRequest: (db, id, projectId) => db.changeRequest.count({ where: { id, projectId, deletedAt: null } }),
  stage: (db, id, projectId) => db.projectStage.count({ where: { id, projectId } }),
};

const REF_LABEL: Record<RefKind, string> = {
  user: "User",
  task: "WBS task",
  document: "Document",
  budget: "Budget line",
  changeRequest: "Change request",
  stage: "Stage",
};

async function checkRefs(def: RegisterDef, db: Db, data: Args, projectId: string) {
  for (const [field, kind] of Object.entries(def.refs ?? {})) {
    const id = data[field];
    if (typeof id !== "string" || !id) continue;
    if (!(await REF_CHECK[kind](db, id, projectId))) {
      throw badRequest(`${REF_LABEL[kind]} does not exist${kind === "user" ? " or is inactive" : " in this project"}`, { field });
    }
  }
}

/** Next PREFIX-NNN for the project (deleted rows keep their codes). */
async function nextCode(def: RegisterDef, db: Db, projectId: string) {
  const base = `${def.codePrefix}-`;
  const rows = await def.model(db).findMany({ where: { projectId, code: { startsWith: base } }, select: { id: true, code: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number(String(r.code).slice(base.length)) || 0), 0);
  return `${base}${String(max + 1).padStart(3, "0")}`;
}

/** DATE columns → "YYYY-MM-DD"; everything else as stored (Decimal/BigInt handled by the JSON replacer). */
export function toDto(def: Pick<RegisterDef, "dates">, row: Row): Row {
  const out: Row = { ...row };
  for (const f of def.dates ?? []) {
    const v = out[f];
    if (v instanceof Date) out[f] = dayOf(v);
  }
  delete out.deletedAt;
  return out;
}

const liveWhere = (def: RegisterDef) => (def.hardDelete ? {} : { deletedAt: null });

async function context(projectId: string, actor: AuthUser, code: PermissionCode) {
  assertPermission(actor, code);
  await assertProjectAccess(prisma, actor, projectId);
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { status: true } });
  return project;
}

function assertWritable(status: string) {
  if (status === "ARCHIVED") throw invalidState("The project is archived; its registers are read-only");
}

export function registerEngine(def: RegisterDef) {
  const loadRow = async (db: Db, projectId: string, id: string) => {
    const row = await def.model(db).findFirst({ where: { id, projectId, ...liveWhere(def) }, include: def.include });
    if (!row) throw notFound(def.label);
    return row;
  };

  return {
    def,

    async list(projectId: string, params: URLSearchParams, actor: AuthUser) {
      await context(projectId, actor, def.perm.view);
      const q = parseListQuery(params, { sortable: def.sortable, defaultSort: def.defaultSort });
      const and: Args[] = [];
      if (q.q && def.search?.length) {
        and.push({ OR: def.search.map((f) => ({ [f]: { contains: q.q, mode: "insensitive" } })) });
      }
      for (const f of def.filters ?? []) {
        const values = csvParam(params, f);
        if (values) and.push({ [f]: values.length === 1 ? values[0] : { in: values } });
      }
      const where = { projectId, ...liveWhere(def), ...(and.length ? { AND: and } : {}) };
      const model = def.model(prisma);
      if (def.unpaged) {
        const rows = await model.findMany({ where, include: def.include, orderBy: q.orderBy, take: 5000 });
        const arranged = def.arrange ? def.arrange(rows) : rows;
        return { data: arranged.map((r) => toDto(def, r)), meta: { page: 1, pageSize: rows.length, total: rows.length, totalPages: 1 } };
      }
      const [rows, total] = await Promise.all([
        model.findMany({ where, include: def.include, orderBy: q.orderBy, skip: q.skip, take: q.take }),
        model.count({ where }),
      ]);
      return { data: rows.map((r) => toDto(def, r)), meta: pageMeta(q, total) };
    },

    async get(projectId: string, id: string, actor: AuthUser) {
      await context(projectId, actor, def.perm.view);
      return toDto(def, await loadRow(prisma, projectId, id));
    },

    async create(projectId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
      const project = await context(projectId, actor, def.perm.create);
      assertWritable(project.status);
      const input = def.createSchema.parse(body) as Args;
      const { today } = await statusContext();
      return prisma.$transaction(async (tx) => {
        const ctx: RegisterCtx = { tx, projectId, actor, today, isCreate: true };
        let data: Args = { ...input };
        if (def.codePrefix) data.code = data.code ? String(data.code).toUpperCase() : await nextCode(def, tx, projectId);
        if (def.prepare) data = await def.prepare(data, ctx, null);
        await checkRefs(def, tx, data, projectId);
        const created = await def.model(tx).create({
          data: { ...data, projectId, createdById: actor.id, ...(def.hardDelete ? {} : { updatedById: actor.id }) },
        });
        const row = await loadRow(tx, projectId, created.id);
        await audit({ action: "CREATE", entityType: def.entityType, entityId: row.id, projectId, after: row }, meta, tx);
        return toDto(def, row);
      });
    },

    async update(projectId: string, id: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
      const project = await context(projectId, actor, def.perm.edit);
      assertWritable(project.status);
      const input = def.updateSchema.parse(body) as Args;
      if (!Object.keys(input).length) throw badRequest("Nothing to update");
      const { today } = await statusContext();
      return prisma.$transaction(async (tx) => {
        const before = await loadRow(tx, projectId, id);
        const ctx: RegisterCtx = { tx, projectId, actor, today, isCreate: false };
        let data: Args = { ...input };
        if (typeof data.code === "string") data.code = data.code.toUpperCase();
        if (def.prepare) data = await def.prepare(data, ctx, before);
        await checkRefs(def, tx, data, projectId);
        await def.model(tx).update({ where: { id }, data: { ...data, ...(def.hardDelete ? {} : { updatedById: actor.id }) } });
        const after = await loadRow(tx, projectId, id);
        await audit({ action: "UPDATE", entityType: def.entityType, entityId: id, projectId, before, after }, meta, tx);
        return toDto(def, after);
      });
    },

    async remove(projectId: string, id: string, actor: AuthUser, meta: RequestMeta) {
      const project = await context(projectId, actor, def.perm.delete);
      assertWritable(project.status);
      const { today } = await statusContext();
      await prisma.$transaction(async (tx) => {
        const before = await loadRow(tx, projectId, id);
        if (def.beforeDelete) await def.beforeDelete(before, { tx, projectId, actor, today, isCreate: false });
        if (def.hardDelete) await def.model(tx).delete({ where: { id } });
        else await def.model(tx).update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
        await audit({ action: "DELETE", entityType: def.entityType, entityId: id, projectId, before }, meta, tx);
      });
    },
  };
}

export type RegisterEngine = ReturnType<typeof registerEngine>;
