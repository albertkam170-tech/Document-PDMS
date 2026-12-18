import "server-only";
import { prisma } from "@/server/db/prisma";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { DeliveryError, sendEmail, sendTelegram } from "./channels";
import { htmlToText } from "./render";
import { emailSettings, telegramSettings } from "./settings";

/*
 * Delivery job. Claims QUEUED rows with FOR UPDATE SKIP LOCKED, so any number
 * of workers (and the embedded scheduler) can run side by side without
 * sending a message twice. A failed attempt is retried with backoff until
 * GENERAL.NOTIFICATION_MAX_RETRIES attempts; permanent errors fail at once.
 * Rows stuck in SENDING (a worker died mid-send) go back to the queue after
 * 10 minutes.
 */

/** Minutes to wait after the n-th failed attempt. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180];
export const backoffMs = (attempt: number) => BACKOFF_MINUTES[Math.min(attempt, BACKOFF_MINUTES.length) - 1]! * 60_000;

export type DeliveryStats = { claimed: number; sent: number; retrying: number; failed: number; skipped: number };

const split = (v: string | null) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export async function deliverDue(limit = 25): Promise<DeliveryStats> {
  const stats: DeliveryStats = { claimed: 0, sent: 0, retrying: 0, failed: 0, skipped: 0 };
  await prisma.$executeRaw`
    UPDATE "NotificationLogs" SET status = 'QUEUED', "updatedAt" = now()
    WHERE status = 'SENDING' AND "updatedAt" < now() - interval '10 minutes'`;

  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "NotificationLogs" SET status = 'SENDING', "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "NotificationLogs"
      WHERE status = 'QUEUED' AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= now())
      ORDER BY "createdAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  stats.claimed = claimed.length;
  if (!claimed.length) return stats;

  const rows = await prisma.notificationLog.findMany({ where: { id: { in: claimed.map((c) => c.id) } }, orderBy: { createdAt: "asc" } });
  const [email, telegram, maxAttempts] = await Promise.all([emailSettings(), telegramSettings(), getConfigNumber("GENERAL.NOTIFICATION_MAX_RETRIES", 5)]);

  for (const r of rows) {
    try {
      if (r.channel === "EMAIL") {
        if (!email.enabled) throw new SkipError("Email notifications are turned off");
        await sendEmail({ to: r.recipientAddress, cc: split(r.cc), bcc: split(r.bcc), subject: r.subject ?? "PDMS", html: r.message, text: htmlToText(r.message) }, email);
      } else if (r.channel === "TELEGRAM") {
        if (!telegram.enabled) throw new SkipError("Telegram notifications are turned off");
        await sendTelegram(r.recipientAddress, r.message);
      }
      await prisma.notificationLog.update({ where: { id: r.id }, data: { status: "SENT", sentAt: new Date(), errorMessage: null, nextRetryAt: null } });
      stats.sent++;
    } catch (err) {
      if (err instanceof SkipError) {
        await prisma.notificationLog.update({ where: { id: r.id }, data: { status: "SKIPPED", errorMessage: err.message, nextRetryAt: null } });
        stats.skipped++;
        continue;
      }
      const e = err instanceof DeliveryError ? err : new DeliveryError(String((err as Error)?.message ?? err).slice(0, 1000), false);
      const attempts = r.retryCount + 1;
      if (e.permanent || attempts >= maxAttempts) {
        await prisma.notificationLog.update({ where: { id: r.id }, data: { status: "FAILED", retryCount: attempts, errorMessage: e.message, nextRetryAt: null } });
        stats.failed++;
      } else {
        const wait = e.retryAfterSeconds ? e.retryAfterSeconds * 1000 : backoffMs(attempts);
        await prisma.notificationLog.update({
          where: { id: r.id },
          data: { status: "QUEUED", retryCount: attempts, errorMessage: e.message, nextRetryAt: new Date(Date.now() + wait) },
        });
        stats.retrying++;
      }
    }
  }
  return stats;
}

class SkipError extends Error {}

/** Delivers until the queue has nothing due (bounded, so one tick cannot run forever). */
export async function drainQueue(maxBatches = 8) {
  const total: DeliveryStats = { claimed: 0, sent: 0, retrying: 0, failed: 0, skipped: 0 };
  for (let i = 0; i < maxBatches; i++) {
    const s = await deliverDue();
    for (const k of Object.keys(total) as (keyof DeliveryStats)[]) total[k] += s[k];
    if (s.claimed < 25) break;
  }
  return total;
}
