/**
 * Performance check against a large portfolio, in the test database only.
 *
 *   npm run test:db && npm run test:perf            (PERF_PROJECTS=400 by default)
 *
 * 1. Creates PERF_PROJECTS projects through the real API (STANDARD template,
 *    28 documents each), so the write path is timed as well.
 * 2. Fills the registers in bulk with SQL: document statuses and due dates,
 *    budgets, costs, risks, WBS tasks and 200k audit rows.
 * 3. Times the read endpoints that scan the whole portfolio, as admin and as a
 *    member of 20 projects, and prints median / p95 per endpoint.
 *
 * It fails (exit 1) when an endpoint's p95 is over PERF_BUDGET_MS (default 800).
 */
import { performance } from "node:perf_hooks";
import { prisma } from "@/server/db/prisma";
import { admin, Client, data, makeUser } from "../helpers/api";

// Seeding sends thousands of requests as one admin; the per-user API limit would stop it.
process.env.API_RATE_LIMIT_PER_MINUTE ??= "1000000";

const PROJECTS = Number(process.env.PERF_PROJECTS ?? 400);
const BUDGET_MS = Number(process.env.PERF_BUDGET_MS ?? 800);
const RUNS = 7;

const url = new URL(process.env.DATABASE_URL!);
if (!url.pathname.endsWith("_test")) throw new Error(`Refusing to seed ${url.pathname}: not a *_test database`);

async function seed() {
  let a = await admin();
  const me = data(await a.call<{ user: { id: string } }>("GET", "auth/me")).user;
  const templateId = data(await a.call<{ id: string; code: string }[]>("GET", "project-templates")).find((t) => t.code === "STANDARD")!.id;

  const t0 = performance.now();
  const ids: string[] = [];
  for (let i = 0; i < PROJECTS; i++) {
    if (i > 0 && i % 250 === 0) a = await admin(); // the API limit is per client IP
    const start = new Date(Date.UTC(2026, 0, 5) + (i % 300) * 86_400_000);
    const end = new Date(start.getTime() + (120 + (i % 400)) * 86_400_000);
    const p = data(
      await a.call<{ id: string }>("POST", "projects", {
        body: {
          code: `PERF-${String(i).padStart(4, "0")}`,
          name: `Perf project ${i}`,
          managerId: me.id,
          templateId,
          plannedStart: start.toISOString().slice(0, 10),
          plannedEnd: end.toISOString().slice(0, 10),
          budgetAmount: 50_000_000 + (i % 37) * 25_000_000,
        },
      }),
    );
    ids.push(p.id);
  }
  const createMs = performance.now() - t0;

  // Bulk fill. Deterministic pseudo-random values from hashtext so runs compare.
  const sql = [
    `UPDATE "Projects" SET status = (ARRAY['PLANNING','ACTIVE','ACTIVE','ACTIVE','ON_HOLD','COMPLETED'])[1 + abs(hashtext(id::text)) % 6],
       health = (ARRAY['GREEN','GREEN','AMBER','RED'])[1 + abs(hashtext(code)) % 4] WHERE code LIKE 'PERF-%'`,
    `UPDATE "ProjectDocuments" d SET
       status = (ARRAY['APPROVED','APPROVED','APPROVED','APPROVED','SUBMITTED','UNDER_REVIEW','DRAFT','DRAFT','NOT_STARTED','NOT_STARTED','REVISION_REQUIRED'])[1 + abs(hashtext(d.id::text)) % 11],
       "dueDate" = DATE '2026-06-01' + (abs(hashtext(d."documentNumber")) % 540)
     FROM "Projects" p WHERE p.id = d."projectId" AND p.code LIKE 'PERF-%'`,
    `UPDATE "ProjectDocuments" SET "approvedAt" = "dueDate"::timestamptz - interval '3 days', "currentVersionNo" = 1
     WHERE status = 'APPROVED' AND "approvedAt" IS NULL`,
    `INSERT INTO "ProjectBudgets" (id, "projectId", "costCategory", "lineItem", "estimateAmount", "budgetAmount", "forecastAmount", status, "updatedAt")
     SELECT gen_random_uuid(), p.id, c, c || ' line', 20000000, 25000000, 27000000, 'APPROVED', now()
     FROM "Projects" p CROSS JOIN unnest(ARRAY['CAPEX','OPEX','VENDOR']) c WHERE p.code LIKE 'PERF-%'`,
    `INSERT INTO "ProjectCosts" (id, "projectId", description, amount, "costDate", status, "recordedById", "updatedAt")
     SELECT gen_random_uuid(), p.id, 'Cost ' || g, 500000 + (g * 13417) % 9000000, DATE '2026-01-05' + (g * 11) % 340, 'PAID', '${me.id}', now()
     FROM "Projects" p CROSS JOIN generate_series(1, 30) g WHERE p.code LIKE 'PERF-%'`,
    `INSERT INTO "ProjectRisks" (id, "projectId", code, title, category, probability, impact, score, level, status, "updatedAt")
     SELECT gen_random_uuid(), p.id, 'R-' || g, 'Risk ' || g, 'TECHNICAL', 1 + g % 5, 1 + (g * 3) % 5, (1 + g % 5) * (1 + (g * 3) % 5),
            CASE WHEN (1 + g % 5) * (1 + (g * 3) % 5) >= 15 THEN 'CRITICAL' WHEN (1 + g % 5) * (1 + (g * 3) % 5) >= 10 THEN 'HIGH'
                 WHEN (1 + g % 5) * (1 + (g * 3) % 5) >= 5 THEN 'MEDIUM' ELSE 'LOW' END,
            (ARRAY['OPEN','MITIGATING','MONITORING','CLOSED'])[1 + g % 4], now()
     FROM "Projects" p CROSS JOIN generate_series(1, 15) g WHERE p.code LIKE 'PERF-%'`,
    `INSERT INTO "ProjectTasks" (id, "projectId", "wbsCode", name, status, "plannedStart", "plannedEnd", "progressPct", "updatedAt")
     SELECT gen_random_uuid(), p.id, g::text, 'Task ' || g, (ARRAY['NOT_STARTED','IN_PROGRESS','COMPLETED'])[1 + g % 3],
            p."plannedStart" + g * 3, p."plannedStart" + g * 3 + 10, (g % 3) * 50, now()
     FROM "Projects" p CROSS JOIN generate_series(1, 40) g WHERE p.code LIKE 'PERF-%'`,
    `INSERT INTO "AuditLogs" (id, "userId", action, "entityType", "entityId", "projectId", "createdAt")
     SELECT gen_random_uuid(), '${me.id}', (ARRAY['CREATE','UPDATE','DOWNLOAD','APPROVE'])[1 + g % 4], 'ProjectDocument', g::text,
            (SELECT id FROM "Projects" WHERE code = 'PERF-' || lpad((g % ${PROJECTS})::text, 4, '0')),
            now() - (g || ' seconds')::interval
     FROM generate_series(1, 200000) g`,
    `ANALYZE`,
  ];
  const t1 = performance.now();
  for (const q of sql) await prisma.$executeRawUnsafe(q);
  const fillMs = performance.now() - t1;

  // A member of 20 projects, to time the scoped (non-admin) paths.
  const member = await makeUser(a, ["PROJECT_MEMBER"]);
  for (const id of ids.slice(0, 20)) {
    await a.call("POST", "projects/[id]/members", { params: { id }, body: { userId: member.id, projectRole: "MEMBER" } });
  }
  return { a, member: member.client, ids, createMs, fillMs };
}

type Probe = { name: string; route: string; params?: Record<string, string>; path?: string };

async function time(c: Client, p: Probe) {
  const samples: number[] = [];
  let status = 0;
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    const r = await c.call("GET", p.route, { params: p.params, path: p.path });
    samples.push(performance.now() - t);
    status = r.status;
  }
  samples.shift(); // first run warms the route module
  samples.sort((x, y) => x - y);
  const q = (f: number) => samples[Math.min(samples.length - 1, Math.floor(f * samples.length))] ?? 0;
  return { name: p.name, status, median: q(0.5), p95: q(0.95) };
}

async function main() {
  const s = await seed();
  const counts = await prisma.$queryRawUnsafe<{ t: string; n: bigint }[]>(
    `SELECT 'projects' t, count(*) n FROM "Projects" UNION ALL SELECT 'documents', count(*) FROM "ProjectDocuments"
     UNION ALL SELECT 'costs', count(*) FROM "ProjectCosts" UNION ALL SELECT 'risks', count(*) FROM "ProjectRisks"
     UNION ALL SELECT 'tasks', count(*) FROM "ProjectTasks" UNION ALL SELECT 'audit', count(*) FROM "AuditLogs"`,
  );
  console.log(`Seeded: ${counts.map((r) => `${r.t} ${r.n}`).join(", ")}`);
  console.log(`Created ${PROJECTS} projects via API in ${(s.createMs / 1000).toFixed(1)} s (${(s.createMs / PROJECTS).toFixed(0)} ms each); bulk fill ${(s.fillMs / 1000).toFixed(1)} s`);

  const one = s.ids[0]!;
  const probes: Probe[] = [
    { name: "executive summary", route: "reports/executive-summary" },
    { name: "report project-summary", route: "reports/[name]", params: { name: "project-summary" } },
    { name: "report document-status", route: "reports/[name]", params: { name: "document-status" } },
    { name: "report workflow-performance", route: "reports/[name]", params: { name: "workflow-performance" } },
    { name: "report project-overdue", route: "reports/[name]", params: { name: "project-overdue" } },
    { name: "projects list", route: "projects", path: "/projects?pageSize=25" },
    { name: "projects search", route: "projects", path: "/projects?search=perf%20project%2037&pageSize=25" },
    { name: "documents list", route: "documents", path: "/documents?pageSize=25" },
    { name: "documents overdue", route: "documents", path: "/documents?status=OVERDUE&pageSize=25" },
    { name: "documents search", route: "documents", path: "/documents?search=charter&pageSize=25" },
    { name: "document map", route: "projects/[id]/document-map", params: { id: one } },
    { name: "gantt", route: "projects/[id]/gantt", params: { id: one } },
    { name: "cost summary", route: "projects/[id]/cost-summary", params: { id: one } },
    { name: "risk matrix", route: "projects/[id]/risk-matrix", params: { id: one } },
    { name: "approvals pending", route: "approvals/pending" },
    { name: "audit logs", route: "audit-logs", path: "/audit-logs?pageSize=50" },
    { name: "audit logs by project", route: "audit-logs", path: `/audit-logs?projectId=${one}&pageSize=50` },
  ];
  const memberProbes = new Set(["executive summary", "projects list", "documents list", "documents overdue", "document map"]);

  const rows: { who: string; name: string; status: number; median: number; p95: number }[] = [];
  for (const p of probes) {
    rows.push({ who: "admin", ...(await time(s.a, p)) });
    if (memberProbes.has(p.name)) rows.push({ who: "member", ...(await time(s.member, p)) });
  }
  console.table(rows.map((r) => ({ who: r.who, endpoint: r.name, status: r.status, "median ms": Math.round(r.median), "p95 ms": Math.round(r.p95) })));

  const bad = rows.filter((r) => r.status !== 200 || r.p95 > BUDGET_MS);
  if (bad.length) {
    console.error(`Over budget (${BUDGET_MS} ms) or failed: ${bad.map((r) => `${r.who} ${r.name} (${r.status}, ${Math.round(r.p95)} ms)`).join("; ")}`);
    process.exitCode = 1;
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
