import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { prisma } from "@/server/db/prisma";
import { scanReminders } from "@/server/modules/notifications/reminders";
import { deliverDue } from "@/server/modules/notifications/delivery";
import { admin, Client, data, makeProject, makeUser } from "../helpers/api";

/*
 * Reminder engine invariants: a scan is safe to repeat (dedup keys), overdue
 * documents produce notifications for their owner, and in-app messages are
 * delivered while email and Telegram are switched off.
 */

let a: Client;
let pm: Awaited<ReturnType<typeof makeUser>>;
let project: { id: string };
const NOW = new Date("2026-12-18T03:00:00Z"); // 10:00 in Asia/Jakarta

before(async () => {
  a = await admin();
  pm = await makeUser(a, ["PROJECT_MANAGER"]);
  // Planned in the past: every template document is overdue on NOW.
  project = await makeProject(a, pm.id, { template: true, plannedStart: "2026-08-03", plannedEnd: "2026-11-27" });
});
after(() => prisma.$disconnect());

async function logsForProject() {
  const ids = (await prisma.projectDocument.findMany({ where: { projectId: project.id }, select: { id: true } })).map((d) => d.id);
  return prisma.notificationLog.count({ where: { entityId: { in: ids } } });
}

describe("reminder scan", () => {
  test("the first scan queues notifications for the overdue documents", async () => {
    const r = await scanReminders(NOW);
    assert.equal(r.today, "2026-12-18");
    assert.ok(r.created > 0, JSON.stringify(r));
    assert.ok((await logsForProject()) >= 28, "at least one message per overdue document");
  });

  test("running the scan again the same day creates nothing new", async () => {
    const before = await logsForProject();
    const r = await scanReminders(NOW);
    assert.equal(r.created, 0, JSON.stringify(r));
    assert.ok(r.duplicates > 0);
    assert.equal(await logsForProject(), before);
  });

  test("two scans at the same time still do not duplicate", async () => {
    const later = new Date("2026-12-19T03:00:00Z");
    const before = await logsForProject();
    const [x, y] = await Promise.all([scanReminders(later), scanReminders(later)]);
    const after = await logsForProject();
    assert.equal(after - before, x.created + y.created, "every created row is counted once");
    const keys = await prisma.notificationLog.groupBy({ by: ["dedupKey"], _count: { _all: true }, having: { dedupKey: { _count: { gt: 1 } } } });
    assert.equal(keys.length, 0);
  });

  test("in-app notifications reach the owner; email/Telegram are skipped while disabled", async () => {
    for (let i = 0; i < 20; i++) if ((await deliverDue(200)).claimed === 0) break;
    const unread = data(await pm.client.call<{ unread: number }>("GET", "notifications/unread-count"));
    assert.ok(unread.unread > 0, JSON.stringify(unread));
    const ids = (await prisma.projectDocument.findMany({ where: { projectId: project.id }, select: { id: true } })).map((d) => d.id);
    const failed = await prisma.notificationLog.count({ where: { entityId: { in: ids }, status: "FAILED" } });
    assert.equal(failed, 0);
  });
});
