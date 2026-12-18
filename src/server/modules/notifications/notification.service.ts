import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, forbidden, invalidState, notFound } from "@/server/http/errors";
import { boolParam, csvParam, pageMeta, parseListQuery } from "@/server/http/pagination";
import { hasPermission } from "@/server/rbac/authorize";
import { DeliveryError, sendEmail, sendTelegram } from "./channels";
import { kickDelivery } from "./outbox";
import { emailLayout, htmlToText } from "./render";
import { emailSettings } from "./settings";

const person = { select: { id: true, fullName: true, email: true } } as const;

export const testSchema = z.object({
  channel: z.enum(["EMAIL", "TELEGRAM", "IN_APP"]),
  /** Email address (EMAIL) or chat ID (TELEGRAM). Empty = yourself. Needs notification:configure. */
  to: z.string().trim().max(200).optional().or(z.literal("")),
});

export const telegramChatSchema = z.object({
  telegramChatId: z
    .string()
    .trim()
    .max(64)
    .regex(/^(-?\d+|@\w+)?$/, "Use the numeric chat ID the bot gave you")
    .nullable(),
});

export const notifications = {
  // ---- Notification center (own notifications) -------------------------------
  async mine(params: URLSearchParams, user: AuthUser) {
    const q = parseListQuery(params, { sortable: ["createdAt"] as const, defaultSort: [{ createdAt: "desc" }] });
    const where: Prisma.UserNotificationWhereInput = { userId: user.id, ...(boolParam(params, "unread") ? { readAt: null } : {}) };
    const [rows, total, unread] = await prisma.$transaction([
      prisma.userNotification.findMany({ where, orderBy: q.orderBy, skip: q.skip, take: q.take }),
      prisma.userNotification.count({ where }),
      prisma.userNotification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { rows, meta: { ...pageMeta(q, total), unread } };
  },

  unreadCount: (user: AuthUser) => prisma.userNotification.count({ where: { userId: user.id, readAt: null } }),

  async markRead(id: string, user: AuthUser) {
    const n = await prisma.userNotification.findUnique({ where: { id } });
    if (!n || n.userId !== user.id) throw notFound("Notification");
    return n.readAt ? n : prisma.userNotification.update({ where: { id }, data: { readAt: new Date() } });
  },

  async markAllRead(user: AuthUser) {
    const r = await prisma.userNotification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  },

  async mySettings(user: AuthUser) {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true, telegramChatId: true } });
    return u;
  },

  async setMyTelegram(input: z.infer<typeof telegramChatSchema>, user: AuthUser, meta: RequestMeta) {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { telegramChatId: true } });
    const value = input.telegramChatId || null;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { telegramChatId: value, updatedById: user.id } });
      await audit({ action: "UPDATE", entityType: "User", entityId: user.id, before, after: { telegramChatId: value } }, meta, tx);
    });
    return this.mySettings(user);
  },

  // ---- Delivery log (administrators and auditors) ----------------------------
  async logs(params: URLSearchParams) {
    const q = parseListQuery(params, { sortable: ["createdAt", "sentAt", "status", "channel"] as const, defaultSort: [{ createdAt: "desc" }] });
    const where: Prisma.NotificationLogWhereInput = {};
    const statuses = csvParam(params, "status");
    const channels = csvParam(params, "channel");
    const sources = csvParam(params, "source");
    if (statuses) where.status = { in: statuses };
    if (channels) where.channel = { in: channels };
    if (sources) where.source = { in: sources };
    const eventType = params.get("eventType");
    if (eventType) where.eventType = eventType;
    const userId = params.get("recipientUserId");
    if (userId) where.recipientUserId = userId;
    const from = params.get("from");
    const to = params.get("to");
    if (from || to) where.createdAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(Date.parse(to) + 86_400_000) } : {}) };
    if (q.q) {
      where.OR = [
        { recipientAddress: { contains: q.q!, mode: "insensitive" } },
        { subject: { contains: q.q!, mode: "insensitive" } },
        { recipientUser: { fullName: { contains: q.q!, mode: "insensitive" } } },
      ];
    }
    const [rows, total, counts] = await prisma.$transaction([
      prisma.notificationLog.findMany({
        where,
        orderBy: q.orderBy,
        skip: q.skip,
        take: q.take,
        select: {
          id: true,
          channel: true,
          eventType: true,
          templateCode: true,
          source: true,
          recipientAddress: true,
          recipientUser: person,
          subject: true,
          status: true,
          retryCount: true,
          nextRetryAt: true,
          sentAt: true,
          errorMessage: true,
          entityType: true,
          entityId: true,
          createdAt: true,
        },
      }),
      prisma.notificationLog.count({ where }),
      prisma.notificationLog.groupBy({ by: ["status"], where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } }, _count: { _all: true }, orderBy: { status: "asc" } }),
    ]);
    const last24h = Object.fromEntries(counts.map((c) => [c.status, (c._count as { _all: number })._all]));
    return { rows, meta: { ...pageMeta(q, total), last24h } };
  },

  async log(id: string) {
    const r = await prisma.notificationLog.findUnique({ where: { id }, include: { recipientUser: person } });
    if (!r) throw notFound("Notification log");
    return { ...r, messageText: r.channel === "EMAIL" ? htmlToText(r.message) : r.message };
  },

  async retry(id: string, actor: AuthUser, meta: RequestMeta) {
    const r = await prisma.notificationLog.findUnique({ where: { id } });
    if (!r) throw notFound("Notification log");
    if (r.channel === "IN_APP") throw invalidState("In-app notifications are delivered at once");
    if (!["FAILED", "SKIPPED"].includes(r.status)) throw invalidState(`Only failed or skipped messages can be retried (this one is ${r.status.toLowerCase()})`);
    if (r.channel === "TELEGRAM" && r.recipientAddress === "-") throw invalidState("This message has no Telegram chat to go to");
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.notificationLog.update({ where: { id }, data: { status: "QUEUED", nextRetryAt: null } });
      await audit({ action: "UPDATE", entityType: "NotificationLog", entityId: id, before: { status: r.status }, after: { status: "QUEUED", retry: true } }, meta, tx);
      return u;
    });
    kickDelivery();
    return { id: updated.id, status: updated.status };
  },

  // ---- Test message (sent at once, logged) ------------------------------------
  async test(input: z.infer<typeof testSchema>, actor: AuthUser, meta: RequestMeta) {
    const self = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, email: true, fullName: true, telegramChatId: true } });
    const custom = !!input.to;
    if (custom && !hasPermission(actor, "notification:configure")) throw forbidden("Only administrators can send a test to someone else");
    const when = new Date().toISOString().replace("T", " ").slice(0, 16);
    const subject = "PDMS test notification";
    const text = `This is a test message from PDMS, sent by ${self.fullName} at ${when} UTC. If you can read it, notifications reach you on this channel.`;

    if (input.channel === "IN_APP") {
      if (custom) throw badRequest("In-app tests go to yourself", { field: "to" });
      await prisma.userNotification.create({ data: { userId: self.id, title: subject, body: text, eventType: "TEST", link: "/notifications" } });
      return { ok: true, channel: input.channel, to: "in-app" };
    }

    let to: string | null;
    if (input.channel === "EMAIL") {
      to = input.to || self.email;
      if (!z.string().email().safeParse(to).success) throw badRequest("Enter a valid email address", { field: "to" });
    } else {
      to = input.to || self.telegramChatId;
      if (!to) throw badRequest("Set your Telegram chat ID first (Notifications › Telegram), or enter a chat ID", { field: "to" });
      if (!/^(-?\d+|@\w+)$/.test(to)) throw badRequest("Use a numeric chat ID (groups start with -) or @channelname", { field: "to" });
    }

    let error: string | null = null;
    const html = emailLayout(`<p>${text}</p>`, { appName: "PDMS" });
    try {
      if (input.channel === "EMAIL") {
        const s = await emailSettings();
        await sendEmail({ to, subject, html, text }, s);
      } else {
        await sendTelegram(to, text);
      }
    } catch (err) {
      error = err instanceof DeliveryError ? err.message : String((err as Error)?.message ?? err).slice(0, 1000);
    }
    await prisma.$transaction(async (tx) => {
      await tx.notificationLog.create({
        data: {
          dedupKey: `test:${randomUUID()}`,
          channel: input.channel,
          eventType: "TEST",
          source: "TEST",
          recipientUserId: custom ? null : self.id,
          recipientAddress: to!,
          subject: input.channel === "EMAIL" ? subject : null,
          message: input.channel === "EMAIL" ? html : text,
          status: error ? "FAILED" : "SENT",
          sentAt: error ? null : new Date(),
          errorMessage: error,
          retryCount: 1,
        },
      });
      await audit({ action: "CONFIGURE", entityType: "NotificationTest", after: { channel: input.channel, to, ok: !error, error } }, meta, tx);
    });
    return { ok: !error, channel: input.channel, to, error };
  },
};
