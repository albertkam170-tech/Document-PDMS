import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { badRequest } from "@/server/http/errors";
import {
  boolParam,
  csvParam,
  pageMeta,
  parseListQuery,
} from "@/server/http/pagination";
import type { Report, ReportColumn } from "@/server/modules/reports/reports";

function dateParam(
  params: URLSearchParams,
  key: string,
  endOfDay = false,
): Date | undefined {
  const v = params.get(key);
  if (!v) return undefined;
  // A bare day means the whole day: "to=2026-12-18" includes that day.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v)
    ? new Date(Date.parse(`${v}T00:00:00Z`) + (endOfDay ? 86_400_000 - 1 : 0))
    : new Date(v);
  if (Number.isNaN(d.getTime()))
    throw badRequest(`Query parameter "${key}" must be a date`);
  return d;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function auditWhere(
  params: URLSearchParams,
  q?: string,
): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];
  for (const key of ["userId", "projectId"] as const) {
    const v = params.get(key);
    if (!v) continue;
    if (!UUID.test(v))
      throw badRequest(`Query parameter "${key}" must be a UUID`);
    and.push({ [key]: v });
  }
  const entityTypes = csvParam(params, "entityType");
  if (entityTypes) and.push({ entityType: { in: entityTypes } });
  const entityId = params.get("entityId");
  if (entityId) and.push({ entityId });
  const actions = csvParam(params, "action");
  if (actions) and.push({ action: { in: actions } });
  const from = dateParam(params, "from");
  const to = dateParam(params, "to", true);
  if (from || to)
    and.push({
      createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) },
    });
  if (q) {
    and.push({
      OR: [
        { entityId: { contains: q, mode: "insensitive" } },
        { entityType: { contains: q, mode: "insensitive" } },
        { requestId: q },
        { ipAddress: { startsWith: q } },
        { user: { fullName: { contains: q, mode: "insensitive" } } },
        { user: { email: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

/** Adds the project code to each row (AuditLogs.projectId has no relation). */
async function withProjects<T extends { projectId: string | null }>(rows: T[]) {
  const ids = [
    ...new Set(rows.map((r) => r.projectId).filter((v): v is string => !!v)),
  ];
  const projects = ids.length
    ? await prisma.project.findMany({
        where: { id: { in: ids } },
        select: { id: true, code: true, name: true },
      })
    : [];
  const by = new Map(projects.map((p) => [p.id, p]));
  return rows.map((r) => ({
    ...r,
    project: r.projectId ? (by.get(r.projectId) ?? null) : null,
  }));
}

export const AUDIT_EXPORT_MAX = 50_000;

const ENTITY_ALIASES: Record<string, string> = {
  DOCUMENT: "ProjectDocument",
  CHANGE_REQUEST: "ChangeRequest",
  BUDGET: "ProjectBudget",
  PROJECT_STAGE: "ProjectStage",
  CLOSURE: "ProjectClosure",
};
/** ProjectDocument → "Project document". */
const labelOf = (t: string) => {
  const words = t.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Read side of the audit trail and login history. */
export const auditQueryService = {
  async listAuditLogs(params: URLSearchParams) {
    const q = parseListQuery(params, {
      sortable: ["createdAt", "action", "entityType"] as const,
      defaultSort: { createdAt: "desc" },
    });
    const where = auditWhere(params, q.q);
    const [rows, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        orderBy: q.orderBy,
        skip: q.skip,
        take: q.take,
        include: {
          user: { select: { id: true, fullName: true, email: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return { data: await withProjects(rows), meta: pageMeta(q, total) };
  },

  async getAuditLog(id: string) {
    const row = await prisma.auditLog.findUnique({
      where: { id },
      include: { user: { select: { id: true, fullName: true, email: true } } },
    });
    return row ? (await withProjects([row]))[0]! : null;
  },

  /**
   * Values for the filter controls. The workflow engine logs approvals under
   * its subject type (DOCUMENT, CHANGE_REQUEST, BUDGET, PROJECT_STAGE) while
   * services log model names; one option covers both spellings.
   */
  async meta() {
    const [actions, entityTypes] = await Promise.all([
      prisma.auditLog.groupBy({ by: ["action"], _count: { _all: true }, orderBy: { action: "asc" } }),
      prisma.auditLog.groupBy({ by: ["entityType"], _count: { _all: true }, orderBy: { entityType: "asc" } }),
    ]);
    const types = new Map<string, { label: string; values: string[]; count: number }>();
    for (const e of entityTypes) {
      const canonical = ENTITY_ALIASES[e.entityType] ?? e.entityType;
      const t = types.get(canonical) ?? { label: labelOf(canonical), values: [], count: 0 };
      t.values.push(e.entityType);
      t.count += e._count._all;
      types.set(canonical, t);
    }
    return {
      actions: actions.map((a) => ({ value: a.action, count: a._count._all })),
      entityTypes: [...types.values()].sort((x, y) => x.label.localeCompare(y.label)).map((t) => ({ value: t.values.join(","), label: t.label, count: t.count })),
    };
  },

  /** The filtered trail as a report (for CSV / Excel), newest first, at most AUDIT_EXPORT_MAX rows. */
  async exportReport(params: URLSearchParams): Promise<Report> {
    const q = params.get("q")?.trim() || undefined;
    const where = auditWhere(params, q);
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: AUDIT_EXPORT_MAX,
        include: { user: { select: { fullName: true, email: true } } },
      }),
    ]);
    const withP = await withProjects(rows);
    const filters: Record<string, string> = {};
    for (const k of [
      "userId",
      "projectId",
      "entityType",
      "entityId",
      "action",
      "from",
      "to",
      "q",
    ])
      if (params.get(k)) filters[k] = params.get(k)!;
    return {
      name: "audit-trail",
      title: "Audit trail",
      description:
        "Who did what and when, with the values before and after each change.",
      generatedAt: new Date().toISOString(),
      filters,
      columns: (
        [
          { key: "createdAt", label: "Time (UTC)", type: "datetime" },
          { key: "user", label: "User" },
          { key: "email", label: "Email" },
          { key: "action", label: "Action" },
          { key: "entityType", label: "Record type" },
          { key: "entityId", label: "Record ID" },
          { key: "project", label: "Project" },
          { key: "ipAddress", label: "IP address" },
          { key: "requestId", label: "Request ID" },
          { key: "before", label: "Before (JSON)" },
          { key: "after", label: "After (JSON)" },
        ] as { key: string; label: string; type?: ReportColumn["type"] }[]
      ).map((c): ReportColumn => ({ ...c, type: c.type ?? "text" })),
      rows: withP.map((r) => ({
        createdAt: r.createdAt.toISOString(),
        user: r.user?.fullName ?? (r.userId ? r.userId : "System"),
        email: r.user?.email ?? null,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        project: r.project?.code ?? null,
        ipAddress: r.ipAddress,
        requestId: r.requestId,
        // Excel caps a cell at 32,767 characters.
        before:
          r.beforeJson == null
            ? null
            : JSON.stringify(r.beforeJson).slice(0, 32_000),
        after:
          r.afterJson == null
            ? null
            : JSON.stringify(r.afterJson).slice(0, 32_000),
      })),
      truncated: total > rows.length,
      summary: { rows: total },
    };
  },

  async listLoginHistory(params: URLSearchParams) {
    const q = parseListQuery(params, {
      sortable: ["createdAt"] as const,
      defaultSort: { createdAt: "desc" },
    });
    const and: Prisma.LoginHistoryWhereInput[] = [];
    const userId = params.get("userId");
    if (userId) and.push({ userId });
    const success = boolParam(params, "success");
    if (success !== undefined) and.push({ success });
    if (q.q)
      and.push({
        OR: [
          { identifier: { contains: q.q, mode: "insensitive" } },
          { ipAddress: { startsWith: q.q } },
        ],
      });
    const from = dateParam(params, "from");
    const to = dateParam(params, "to", true);
    if (from || to)
      and.push({
        createdAt: {
          ...(from ? { gte: from } : {}),
          ...(to ? { lte: to } : {}),
        },
      });
    const where: Prisma.LoginHistoryWhereInput = and.length ? { AND: and } : {};
    const [rows, total] = await prisma.$transaction([
      prisma.loginHistory.findMany({
        where,
        orderBy: q.orderBy,
        skip: q.skip,
        take: q.take,
        include: { user: { select: { id: true, fullName: true } } },
      }),
      prisma.loginHistory.count({ where }),
    ]);
    return { data: rows, meta: pageMeta(q, total) };
  },
};
