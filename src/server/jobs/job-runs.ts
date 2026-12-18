import "server-only";
import { hostname } from "node:os";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { scanReminders } from "@/server/modules/notifications/reminders";

/*
 * Reminder scan runs, recorded in JobRuns. The claim runs under a PostgreSQL
 * advisory lock, so with several workers (or a worker plus the embedded
 * scheduler) only one scan starts per interval. Scans are also idempotent
 * (dedup keys), so an overlap would cost time, not duplicate messages.
 */

export const REMINDER_SCAN = "REMINDER_SCAN";

export async function runReminderScan(trigger: "SCHEDULE" | "MANUAL", startedById?: string | null) {
  const intervalMin = await getConfigNumber("JOBS.REMINDER_SCAN_MINUTES", 15);
  const run = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pdms:reminder-scan'))`;
    // A run left RUNNING by a process that died is closed after 30 minutes.
    await tx.jobRun.updateMany({
      where: { job: REMINDER_SCAN, status: "RUNNING", startedAt: { lt: new Date(Date.now() - 30 * 60_000) } },
      data: { status: "FAILED", finishedAt: new Date(), errorMessage: "Abandoned: the process stopped during the run" },
    });
    if (await tx.jobRun.count({ where: { job: REMINDER_SCAN, status: "RUNNING" } })) return null;
    if (trigger === "SCHEDULE") {
      const last = await tx.jobRun.findFirst({ where: { job: REMINDER_SCAN }, orderBy: { startedAt: "desc" } });
      if (last && Date.now() - last.startedAt.getTime() < intervalMin * 60_000 - 5_000) return null;
    }
    await tx.jobRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
    return tx.jobRun.create({ data: { job: REMINDER_SCAN, trigger, status: "RUNNING", host: hostname().slice(0, 120), startedById: startedById ?? null } });
  });
  if (!run) return null;
  try {
    const summary = await scanReminders();
    return prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "SUCCEEDED", finishedAt: new Date(), summary: summary as unknown as Prisma.InputJsonValue },
    });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", job: REMINDER_SCAN, msg: (err as Error).message, stack: (err as Error).stack }));
    return prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), errorMessage: String((err as Error).message ?? err).slice(0, 2000) },
    });
  }
}
