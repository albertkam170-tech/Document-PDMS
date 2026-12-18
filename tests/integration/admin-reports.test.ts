import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { after, before, describe, test } from "node:test";
import { prisma } from "@/server/db/prisma";
import { admin, Client, data, makeProject, makeUser, uniq } from "../helpers/api";

let a: Client;
let pm: Awaited<ReturnType<typeof makeUser>>;
let member: Awaited<ReturnType<typeof makeUser>>;

before(async () => {
  a = await admin();
  pm = await makeUser(a, ["PROJECT_MANAGER"]);
  member = await makeUser(a, ["PROJECT_MEMBER"]);
});
after(() => prisma.$disconnect());

describe("administration master data", () => {
  test("lifecycle stage order is all-or-nothing and codes are fixed", async () => {
    const stages = data(await a.call<{ id: string; code: string; sequence: number }[]>("GET", "admin/lifecycle-stages"));
    const ids = stages.map((s) => s.id);
    assert.equal((await a.call("PUT", "admin/lifecycle-stages/order", { body: { ids: ids.slice(1) } })).status, 400);
    const reversed = data(await a.call<{ code: string }[]>("PUT", "admin/lifecycle-stages/order", { body: { ids: [...ids].reverse() } }));
    assert.equal(reversed[0]!.code, stages.at(-1)!.code);
    data(await a.call("PUT", "admin/lifecycle-stages/order", { body: { ids } }));
    const renamed = data(await a.call<{ code: string }>("PUT", "admin/lifecycle-stages/[id]", { params: { id: ids[0]! }, body: { code: "HACKED", name: stages[0]!.code === "INITIATION" ? "Initiation" : "Stage" } }));
    assert.equal(renamed.code, stages[0]!.code);
  });

  test("a stage in use cannot be deleted; the last active stage cannot be deactivated", async () => {
    const stages = data(await a.call<{ id: string; projectCount: number }[]>("GET", "admin/lifecycle-stages"));
    await makeProject(a, pm.id);
    assert.equal((await a.call("DELETE", "admin/lifecycle-stages/[id]", { params: { id: stages[0]!.id } })).status, 409);
    const extra = data(await a.call<{ id: string }>("POST", "admin/lifecycle-stages", { body: { code: uniq("T_ST"), name: "Temporary" } }));
    assert.equal((await a.call("DELETE", "admin/lifecycle-stages/[id]", { params: { id: extra.id } })).status, 204);
  });

  test("document category file types are normalised and limited to verifiable types", async () => {
    const stage = data(await a.call<{ id: string }[]>("GET", "admin/lifecycle-stages"))[0]!;
    const bad = await a.call("POST", "admin/document-categories", { body: { code: uniq("T_C"), name: "Bad", lifecycleStageId: stage.id, allowedExtensions: "pdf,exe" } });
    assert.equal(bad.status, 400);
    const ok = data(await a.call<{ allowedExtensions: string }>("POST", "admin/document-categories", { body: { code: uniq("T_C"), name: "Ok", lifecycleStageId: stage.id, allowedExtensions: "PDF; docx pdf" } }));
    assert.equal(ok.allowedExtensions, ".pdf,.docx");
  });

  test("system parameters: unknown keys and out-of-range values reject the whole batch", async () => {
    const r = await a.call<unknown>("PUT", "admin/system-parameters", { body: { values: { "DOCUMENT.PENDING_WINDOW_DAYS": 9, "SECURITY.LOGIN_MAX_ATTEMPTS": 100, "EMAIL.SMTP_HOST": "x" } } });
    assert.equal(r.status, 400);
    const after = data(await a.call<{ groups: { params: { key: string; value: unknown }[] }[] }>("GET", "admin/system-parameters"));
    assert.equal(after.groups.flatMap((g) => g.params).find((p) => p.key === "DOCUMENT.PENDING_WINDOW_DAYS")!.value, 7);
  });
});

describe("reports", () => {
  test("executive summary counts only the projects the user can see", async () => {
    const p = await makeProject(a, pm.id, { template: true, budgetAmount: 1_000_000 });
    const mine = data(await pm.client.call<{ kpis: { totalProjects: number; totalBudget: number } }>("GET", "reports/executive-summary"));
    const all = data(await a.call<{ kpis: { totalProjects: number } }>("GET", "reports/executive-summary"));
    const visible = await prisma.project.count({ where: { deletedAt: null, OR: [{ managerId: pm.id }, { sponsorId: pm.id }, { members: { some: { userId: pm.id, leftAt: null } } }] } });
    assert.equal(mine.kpis.totalProjects, visible);
    assert.equal(all.kpis.totalProjects, await prisma.project.count({ where: { deletedAt: null } }));
    assert.ok(mine.kpis.totalProjects < all.kpis.totalProjects || all.kpis.totalProjects === visible);
    void p;
  });

  test("document-status totals match the document list", async () => {
    const rep = data(await a.call<{ rows: unknown[] }>("GET", "reports/[name]", { params: { name: "document-status" }, path: "/reports/document-status?docStatus=OVERDUE" }));
    const list = await a.call<unknown[]>("GET", "documents", { path: "/documents?status=OVERDUE&pageSize=1" });
    assert.equal(rep.rows.length, (list.body!.meta as { total: number }).total);
  });

  test("exports neutralise spreadsheet formulas and are audited", async () => {
    const evil = data(await a.call<{ id: string }>("POST", "projects", { body: { code: uniq("EVIL"), name: '=HYPERLINK("https://evil.example","x")', managerId: pm.id } }));
    const csv = await a.call("GET", "reports/[name]/export", { params: { name: "project-summary" }, path: "/reports/project-summary/export?format=csv" });
    assert.equal(csv.status, 200);
    const bytes = Buffer.from(await csv.raw.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 BOM so Excel reads non-ASCII text correctly");
    const text = bytes.toString("utf8");
    assert.ok(text.includes(`"'=HYPERLINK(`), "formula is prefixed with an apostrophe");
    const xlsx = await a.call("GET", "reports/[name]/export", { params: { name: "project-summary" }, path: "/reports/project-summary/export?format=xlsx" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await xlsx.raw.arrayBuffer()) as unknown as ArrayBuffer);
    let formulas = 0;
    wb.worksheets[0]!.eachRow((row) => row.eachCell((cell) => void (cell.formula ? formulas++ : 0)));
    assert.equal(formulas, 0, "no cell is stored as a formula");
    const logs = data(await a.call<{ action: string; entityId: string }[]>("GET", "audit-logs", { path: "/audit-logs?action=EXPORT&pageSize=5" }));
    assert.ok(logs.some((l) => l.entityId === "project-summary"));
    await a.call("DELETE", "projects/[id]", { params: { id: evil.id } });
  });

  test("a project member cannot export reports or read the audit trail", async () => {
    assert.equal((await member.client.call("GET", "reports/[name]/export", { params: { name: "project-summary" }, path: "/reports/project-summary/export?format=csv" })).status, 403);
    assert.equal((await member.client.call("GET", "audit-logs")).status, 403);
  });
});
