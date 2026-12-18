import "server-only";
import type { Prisma } from "@prisma/client";
import type { Db } from "@/server/db/prisma";
import { env } from "@/server/config/env";
import { emailLayout, render, type TemplateContext } from "./render";
import { emailSettings, telegramSettings } from "./settings";

/*
 * Notification outbox. Callers describe *who* should hear about *what*; this
 * renders the templates and writes one NotificationLog row per channel.
 *
 * - Pass the transaction client: the rows then commit or roll back together
 *   with the change that caused them (no message for a rolled-back approval).
 * - dedupKey is unique: the same event for the same recipient and channel is
 *   written once, however often a scan or a retry runs. Within one call the
 *   first notice with a key wins (callers order rules most specific first).
 * - IN_APP rows are delivered at once (UserNotifications); EMAIL and TELEGRAM
 *   rows start QUEUED and the delivery job sends them.
 * - A channel that is turned off, or a user without a Telegram chat ID, gives a
 *   SKIPPED row with the reason, so "why did I not get it?" has an answer.
 * - A template that is inactive for a channel switches that channel off for
 *   that event (no row).
 */

export const CHANNELS = ["EMAIL", "TELEGRAM", "IN_APP"] as const;
export type Channel = (typeof CHANNELS)[number];
export type NoticeSource = "WORKFLOW" | "REMINDER" | "ESCALATION" | "TEST" | "SYSTEM";

export type Notice = {
  templateCode: string;
  source: NoticeSource;
  /** A person… */
  userId?: string | null;
  /** …or a Telegram group chat (Telegram only). */
  chatId?: string | null;
  channels: readonly Channel[];
  /** Identifies the event for this recipient; the channel is appended. */
  dedupKey: string;
  ctx: TemplateContext;
  /** Path inside PDMS, e.g. /documents/123; becomes the absolute {{link}}. */
  path?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  projectId?: string | null;
};

const APP_NAME = "PDMS";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Fallback when a template has no HTML body: text with line breaks and a link button. */
function textToHtml(text: string, link: string | null) {
  const body = escapeHtml(link ? text.replace(link, "").trim() : text).replace(/\n/g, "<br>");
  return link ? `${body}<p><a href="${escapeHtml(link)}" style="color:#2563eb">Open in PDMS</a></p>` : body;
}

export type EnqueueResult = { created: number; queued: number; duplicates: number };

export async function enqueue(db: Db, notices: Notice[]): Promise<EnqueueResult> {
  if (!notices.length) return { created: 0, queued: 0, duplicates: 0 };

  const codes = [...new Set(notices.map((n) => n.templateCode))];
  const templates = await db.notificationTemplate.findMany({ where: { code: { in: codes }, isActive: true } });
  const tpl = new Map(templates.map((t) => [`${t.code}|${t.channel}`, t]));

  const userIds = [...new Set(notices.map((n) => n.userId).filter((x): x is string => !!x))];
  const users = new Map(
    (
      await db.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, email: true, fullName: true, telegramChatId: true, isActive: true, deletedAt: true },
      })
    ).map((u) => [u.id, u]),
  );
  const [email, telegram] = await Promise.all([emailSettings(), telegramSettings()]);
  const appUrl = env().APP_URL.replace(/\/+$/, "");
  const now = new Date();

  const rows: Prisma.NotificationLogCreateManyInput[] = [];
  const inApp = new Map<string, Prisma.UserNotificationCreateManyInput>();
  const seen = new Set<string>();

  for (const n of notices) {
    const user = n.userId ? users.get(n.userId) : null;
    if (n.userId && (!user || !user.isActive || user.deletedAt)) continue;
    const link = n.path ? `${appUrl}${n.path}` : (n.ctx.link ?? null);
    const ctx: TemplateContext = { appName: APP_NAME, ...n.ctx, link, recipient: { name: user?.fullName ?? n.ctx.recipient?.name ?? "" } };

    for (const channel of n.channels) {
      const t = tpl.get(`${n.templateCode}|${channel}`);
      if (!t) continue;
      if (!user && channel !== "TELEGRAM") continue; // group chats exist only on Telegram
      const dedupKey = `${n.dedupKey}:${channel}`.slice(0, 300);
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const base = {
        dedupKey,
        channel,
        eventType: t.eventType,
        templateCode: t.code,
        source: n.source,
        recipientUserId: user?.id ?? null,
        entityType: n.entityType ?? null,
        entityId: n.entityId ?? null,
        projectId: n.projectId ?? null,
      };

      if (channel === "IN_APP") {
        const plain = { ...ctx, link: "" };
        const body = render(t.bodyText, plain).trim();
        const title = (render(t.subject, plain) || body.split("\n")[0] || t.code).replace(/^\[PDMS\]\s*/, "").slice(0, 250);
        rows.push({ ...base, recipientAddress: "in-app", subject: title, message: body, status: "SENT", sentAt: now });
        inApp.set(dedupKey, { userId: user!.id, title, body, link: n.path ?? null, eventType: t.eventType });
      } else if (channel === "EMAIL") {
        const subject = render(t.subject ?? t.code, ctx).slice(0, 300);
        const inner = t.bodyHtml ? render(t.bodyHtml, ctx, "html") : textToHtml(render(t.bodyText, ctx), link);
        const off = !email.enabled ? "Email notifications are turned off" : null;
        rows.push({
          ...base,
          recipientAddress: user!.email,
          cc: email.defaultCc.join(", ") || null,
          bcc: email.defaultBcc.join(", ") || null,
          subject,
          message: emailLayout(inner, { appName: APP_NAME, link }),
          status: off ? "SKIPPED" : "QUEUED",
          errorMessage: off,
        });
      } else {
        const chat = user ? user.telegramChatId : (n.chatId ?? null);
        const off = !telegram.enabled
          ? "Telegram notifications are turned off"
          : !chat
            ? user
              ? "The user has no Telegram chat ID"
              : "No group chat ID is set"
            : null;
        rows.push({
          ...base,
          recipientAddress: chat ?? "-",
          subject: null,
          message: render(t.bodyText, ctx),
          status: off ? "SKIPPED" : "QUEUED",
          errorMessage: off,
        });
      }
    }
  }
  if (!rows.length) return { created: 0, queued: 0, duplicates: 0 };

  // ON CONFLICT (dedupKey) DO NOTHING; returns only the rows actually written.
  const inserted = await db.notificationLog.createManyAndReturn({
    data: rows,
    skipDuplicates: true,
    select: { dedupKey: true, channel: true, status: true },
  });
  const fresh = inserted.filter((r) => r.channel === "IN_APP").map((r) => inApp.get(r.dedupKey)!);
  if (fresh.length) await db.userNotification.createMany({ data: fresh });
  const queued = inserted.filter((r) => r.status === "QUEUED").length;
  if (queued) kickDelivery();
  return { created: inserted.length, queued, duplicates: rows.length - inserted.length };
}

/**
 * Asks an in-process scheduler (if this process runs one) to deliver soon.
 * A short delay lets the caller's transaction commit first; the separate
 * worker simply picks the rows up on its next poll.
 */
export function kickDelivery() {
  const g = globalThis as { __pdmsKickDelivery?: () => void };
  if (g.__pdmsKickDelivery) setTimeout(g.__pdmsKickDelivery, 750);
}
