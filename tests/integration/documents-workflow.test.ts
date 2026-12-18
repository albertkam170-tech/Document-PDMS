import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { prisma } from "@/server/db/prisma";
import { admin, Client, data, makeProject, makeUser, uniq } from "../helpers/api";

/*
 * End-to-end through the API: a project from the standard template, project
 * scoping, document upload and versioning, and a document approval workflow
 * with revision, resubmission and approval.
 */

type Doc = { id: string; status: string; category: { code: string }; documentNumber: string };
type Detail = { id: string; status: string; currentVersionNo: number; versions: { id: string; versionNo: number }[]; can: Record<string, boolean> };

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`);
const fileForm = (name: string, bytes: Buffer, note?: string) => {
  const f = new FormData();
  f.set("file", new Blob([new Uint8Array(bytes)]), name);
  if (note) f.set("changeNote", note);
  return f;
};

let a: Client;
let pm: Awaited<ReturnType<typeof makeUser>>;
let approver: Awaited<ReturnType<typeof makeUser>>;
let member: Awaited<ReturnType<typeof makeUser>>;
let outsider: Awaited<ReturnType<typeof makeUser>>;
let project: { id: string; code: string };
let riskPlan: Doc;
let workflowId: string;

before(async () => {
  a = await admin();
  [pm, approver, member, outsider] = await Promise.all([
    makeUser(a, ["PROJECT_MANAGER"]),
    makeUser(a, ["APPROVER"]),
    makeUser(a, ["PROJECT_MEMBER"]),
    makeUser(a, ["PROJECT_MEMBER"]),
  ]);
  project = await makeProject(a, pm.id, { template: true });
  data(await a.call("POST", "projects/[id]/members", { params: { id: project.id }, body: { userId: member.id, projectRole: "MEMBER" } }));
});

after(async () => {
  if (workflowId) await a.call("POST", "workflows/[id]/deactivate", { params: { id: workflowId } });
  await prisma.$disconnect();
});

describe("projects and documents", () => {
  test("a project from the standard template gets 7 stages and 28 numbered documents", async () => {
    const stages = data(await pm.client.call<unknown[]>("GET", "projects/[id]/stages", { params: { id: project.id } }));
    assert.equal(stages.length, 7);
    const docs = data(await pm.client.call<Doc[]>("GET", "documents", { path: `/documents?projectId=${project.id}&pageSize=100` }));
    assert.equal(docs.length, 28);
    assert.ok(docs.every((d) => d.documentNumber.startsWith(`${project.code}-`) && d.documentNumber.endsWith("-001")));
    riskPlan = docs.find((d) => d.category.code === "RISK_PLAN")!;
    assert.ok(riskPlan);
  });

  test("project access: a non-member gets 403, a member can read", async () => {
    assert.equal((await outsider.client.call("GET", "projects/[id]", { params: { id: project.id } })).status, 403);
    assert.equal((await outsider.client.call("GET", "documents/[id]", { params: { id: riskPlan.id } })).status, 403);
    assert.equal((await member.client.call("GET", "projects/[id]", { params: { id: project.id } })).status, 200);
    const listed = data(await outsider.client.call<Doc[]>("GET", "documents", { path: `/documents?projectId=${project.id}` }));
    assert.equal(listed.length, 0, "a non-member's document list does not leak the project's documents");
  });

  test("a member cannot delete documents or edit the project", async () => {
    assert.equal((await member.client.call("DELETE", "documents/[id]", { params: { id: riskPlan.id } })).status, 403);
    assert.equal((await member.client.call("PUT", "projects/[id]", { params: { id: project.id }, body: { name: "Hijacked" } })).status, 403);
  });

  test("uploads are checked by content and versioned; downloads return the exact bytes", async () => {
    const fake = await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("plan.pdf", Buffer.from("MZ not a pdf")) });
    assert.equal(fake.status, 415);
    const exe = await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("plan.exe", Buffer.from("MZ....")) });
    assert.equal(exe.status, 415);
    const v1bytes = pdf("version one");
    assert.equal((await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("Rencana risiko ü.pdf", v1bytes, "first") })).status, 201);
    assert.equal((await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("plan v2.pdf", pdf("version two")) })).status, 201);
    const d = data(await pm.client.call<Detail>("GET", "documents/[id]", { params: { id: riskPlan.id } }));
    assert.equal(d.currentVersionNo, 2);
    assert.equal(d.status, "DRAFT");
    const v1 = d.versions.find((v) => v.versionNo === 1)!;
    const dl = await member.client.call("GET", "documents/[id]/versions/[versionId]/download", { params: { id: riskPlan.id, versionId: v1.id } });
    assert.equal(dl.status, 200);
    assert.ok(Buffer.from(await dl.raw.arrayBuffer()).equals(v1bytes), "version 1 is preserved byte for byte");
    assert.match(dl.headers.get("content-disposition") ?? "", /filename\*=UTF-8''Rencana%20risiko%20%C3%BC\.pdf/);
    assert.equal(dl.headers.get("x-content-type-options"), "nosniff");
  });
});

describe("document approval workflow", () => {
  before(async () => {
    const roles = data(await a.call<{ id: string; code: string }[]>("GET", "roles"));
    const cats = data(await a.call<{ id: string; code: string }[]>("GET", "document-categories"));
    const wf = data(
      await a.call<{ id: string }>("POST", "workflows", {
        body: {
          code: uniq("T_WF"),
          name: "Risk plan review (test)",
          category: "DOCUMENT",
          documentCategoryId: cats.find((c) => c.code === "RISK_PLAN")!.id,
          onReject: "TERMINATE",
          levels: [{ name: "Risk approver", approvalMode: "ANY", approvers: [{ approverType: "ROLE", roleId: roles.find((r) => r.code === "APPROVER")!.id }] }],
        },
      }),
    );
    workflowId = wf.id;
    data(await a.call("POST", "workflows/[id]/activate", { params: { id: workflowId } }));
  });

  const pendingFor = async (c: Client) =>
    data(await c.call<{ id: string; instanceId: string; subject: { title: string } | null }[]>("GET", "approvals/pending", { path: "/approvals/pending?pageSize=100" }));

  test("submit starts the workflow and locks the document against uploads", async () => {
    const r = await pm.client.call("POST", "documents/[id]/submit", { params: { id: riskPlan.id }, body: { comment: "please review" } });
    assert.equal(r.status, 200, JSON.stringify(r.body?.error));
    const d = data(await pm.client.call<Detail>("GET", "documents/[id]", { params: { id: riskPlan.id } }));
    assert.ok(["SUBMITTED", "UNDER_REVIEW"].includes(d.status), d.status);
    const blocked = await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("x.pdf", pdf("during review")) });
    assert.equal(blocked.status, 409);
  });

  test("only the assigned approver sees and decides the task", async () => {
    const tasks = await pendingFor(approver.client);
    assert.equal(tasks.length, 1);
    assert.equal((await pendingFor(member.client)).length, 0);
    const stranger = await outsider.client.call("POST", "approvals/[taskId]/[decision]", { params: { taskId: tasks[0]!.id, decision: "approve" }, body: {} });
    assert.ok([403, 404].includes(stranger.status), String(stranger.status));
  });

  test("revision needs a reason, returns the document, and resubmission creates a new task", async () => {
    const [task] = await pendingFor(approver.client);
    const noReason = await approver.client.call("POST", "approvals/[taskId]/[decision]", { params: { taskId: task!.id, decision: "revision" }, body: {} });
    assert.equal(noReason.status, 400);
    data(await approver.client.call("POST", "approvals/[taskId]/[decision]", { params: { taskId: task!.id, decision: "revision" }, body: { comment: "Add the mitigation owners" } }));
    let d = data(await pm.client.call<Detail>("GET", "documents/[id]", { params: { id: riskPlan.id } }));
    assert.equal(d.status, "REVISION_REQUIRED");
    assert.equal((await pm.client.call("POST", "documents/[id]/upload", { params: { id: riskPlan.id }, form: fileForm("plan v3.pdf", pdf("version three")) })).status, 201);
    data(await pm.client.call("POST", "documents/[id]/submit", { params: { id: riskPlan.id }, body: {} }));
    const [again] = await pendingFor(approver.client);
    assert.ok(again && again.id !== task!.id, "a fresh task after resubmission");
    data(await approver.client.call("POST", "approvals/[taskId]/[decision]", { params: { taskId: again.id, decision: "approve" }, body: { comment: "OK" } }));
    d = data(await pm.client.call<Detail>("GET", "documents/[id]", { params: { id: riskPlan.id } }));
    assert.equal(d.status, "APPROVED");
    assert.equal(d.currentVersionNo, 3);
  });

  test("the approval history and the audit trail record every step", async () => {
    const history = data(await pm.client.call<{ action: string }[]>("GET", "documents/[id]/approvals", { params: { id: riskPlan.id } }));
    assert.ok(history.length >= 2, JSON.stringify(history));
    const logs = data(await a.call<{ action: string }[]>("GET", "audit-logs", { path: `/audit-logs?projectId=${project.id}&pageSize=100` }));
    const actions = new Set(logs.map((l) => l.action));
    for (const x of ["CREATE", "UPLOAD", "SUBMIT", "APPROVE", "DOWNLOAD"]) assert.ok(actions.has(x), `audit has ${x}: ${[...actions].join(",")}`);
  });
});
