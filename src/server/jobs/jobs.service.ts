import "server-only";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest } from "@/server/http/errors";
import { getConfigNumber, getConfigString, writeConfig } from "@/server/modules/config/config.service";
import { drainQueue } from "@/server/modules/notifications/delivery";
import { REMINDER_SCAN, runReminderScan } from "./job-runs";
import { schedulerState } from "./scheduler";

export const jobSettingsSchema = z.object({
  reminderScanMinutes: z.coerce.number().int().min(1).max(1440),
  deliveryPollSeconds: z.coerce.number().int().min(2).max(3600),
  maxAttempts: z.coerce.number().int().min(1).max(20),
  timezone: z
    .string()
    .trim()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone; use an IANA name such as Asia/Jakarta"),
});

export const jobs = {
  async status() {
    const [heartbeatRow, runs, queue, oldestQueued] = await Promise.all([
      prisma.systemConfiguration.findUnique({ where: { key: "JOBS.WORKER_HEARTBEAT" } }),
      prisma.jobRun.findMany({ where: { job: REMINDER_SCAN }, orderBy: { startedAt: "desc" }, take: 15 }),
      prisma.notificationLog.groupBy({ by: ["status"], where: { status: { in: ["QUEUED", "SENDING"] } }, _count: { _all: true } }),
      prisma.notificationLog.findFirst({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    let heartbeat: { host: string; mode: string; at: string; since: string } | null = null;
    try {
      heartbeat = heartbeatRow?.value ? JSON.parse(heartbeatRow.value) : null;
    } catch {
      heartbeat = null;
    }
    const local = schedulerState();
    return {
      scheduler: {
        alive: !!heartbeat && Date.now() - Date.parse(heartbeat.at) < 3 * 60_000,
        heartbeat,
        inThisProcess: local && !local.stopped ? { mode: local.mode, since: local.startedAt } : null,
      },
      queue: { queued: queue.find((q) => q.status === "QUEUED")?._count._all ?? 0, sending: queue.find((q) => q.status === "SENDING")?._count._all ?? 0, oldestQueuedAt: oldestQueued?.createdAt ?? null },
      settings: {
        reminderScanMinutes: await getConfigNumber("JOBS.REMINDER_SCAN_MINUTES", 15),
        deliveryPollSeconds: await getConfigNumber("JOBS.DELIVERY_POLL_SECONDS", 10),
        maxAttempts: await getConfigNumber("GENERAL.NOTIFICATION_MAX_RETRIES", 5),
        timezone: await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta"),
      },
      runs,
    };
  },

  async run(job: string, actor: AuthUser, meta: RequestMeta) {
    if (job === "reminder-scan") {
      const run = await runReminderScan("MANUAL", actor.id);
      const delivery = await drainQueue();
      await audit({ action: "RUN_JOB", entityType: "JobRun", entityId: run?.id ?? null, after: { job, status: run?.status ?? "SKIPPED", delivery } }, meta);
      return { job, run, delivery, skipped: !run ? "Another scan is running; try again in a minute" : null };
    }
    if (job === "delivery") {
      const delivery = await drainQueue();
      await audit({ action: "RUN_JOB", entityType: "JobRun", after: { job, delivery } }, meta);
      return { job, run: null, delivery, skipped: null };
    }
    throw badRequest("Unknown job; use reminder-scan or delivery");
  },

  async updateSettings(input: z.infer<typeof jobSettingsSchema>, actor: AuthUser, meta: RequestMeta) {
    const entries = [
      { key: "JOBS.REMINDER_SCAN_MINUTES", group: "JOBS", value: String(input.reminderScanMinutes), description: "Minutes between reminder scans" },
      { key: "JOBS.DELIVERY_POLL_SECONDS", group: "JOBS", value: String(input.deliveryPollSeconds), description: "Seconds between checks of the delivery queue" },
      { key: "GENERAL.NOTIFICATION_MAX_RETRIES", group: "GENERAL", value: String(input.maxAttempts), description: "Delivery attempts before a notification is marked FAILED" },
      { key: "GENERAL.TIMEZONE", group: "GENERAL", value: input.timezone, description: "Time zone for due dates and reminder days" },
    ];
    await prisma.$transaction(async (tx) => {
      await writeConfig(tx, entries, actor.id);
      await audit({ action: "CONFIGURE", entityType: "JobSettings", after: Object.fromEntries(entries.map((e) => [e.key, e.value])) }, meta, tx);
    });
    return this.status();
  },
};
