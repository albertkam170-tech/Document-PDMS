import "server-only";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { env } from "@/server/config/env";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { getConfigBool, getConfigString, readConfigFresh, writeConfig } from "@/server/modules/config/config.service";

/*
 * Email and Telegram channel settings.
 *
 * Source of truth, per setting:
 *  - Email: when SMTP_HOST is set in the environment, every SMTP connection
 *    setting (host, port, security, user, password, from) comes from the
 *    environment and is read-only here. Otherwise all of them come from
 *    SystemConfigurations, with the password encrypted (AES-256-GCM).
 *  - Telegram: TELEGRAM_BOT_TOKEN / TELEGRAM_DEFAULT_CHAT_ID override the
 *    stored value one by one when they are set.
 * Secrets are never returned by the API; only whether they are set.
 */

export const SMTP_SECURITY = ["STARTTLS", "SSL", "NONE"] as const;

const K = {
  emailEnabled: "EMAIL.ENABLED",
  host: "EMAIL.SMTP_HOST",
  port: "EMAIL.SMTP_PORT",
  security: "EMAIL.SMTP_SECURITY",
  user: "EMAIL.SMTP_USER",
  password: "EMAIL.SMTP_PASSWORD",
  fromAddress: "EMAIL.FROM_ADDRESS",
  fromName: "EMAIL.FROM_NAME",
  replyTo: "EMAIL.REPLY_TO",
  defaultCc: "EMAIL.DEFAULT_CC",
  defaultBcc: "EMAIL.DEFAULT_BCC",
  telegramEnabled: "TELEGRAM.ENABLED",
  botToken: "TELEGRAM.BOT_TOKEN",
  defaultChatId: "TELEGRAM.DEFAULT_CHAT_ID",
  apiBase: "TELEGRAM.API_BASE",
} as const;

export type EmailSettings = {
  enabled: boolean;
  host: string | null;
  port: number;
  security: (typeof SMTP_SECURITY)[number];
  user: string | null;
  password: string | null;
  fromAddress: string | null;
  fromName: string;
  replyTo: string | null;
  defaultCc: string[];
  defaultBcc: string[];
  managedByEnv: boolean;
};

export type TelegramSettings = {
  enabled: boolean;
  botToken: string | null;
  defaultChatId: string | null;
  apiBase: string;
  tokenFromEnv: boolean;
  chatFromEnv: boolean;
};

const list = (v: string | null | undefined) =>
  (v ?? "")
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** "Name <a@b.c>" or "a@b.c" → parts. */
function parseFrom(v: string): { address: string; name: string | null } {
  const m = /^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/.exec(v);
  return m ? { address: m[2]!.trim(), name: m[1]!.trim() || null } : { address: v.trim(), name: null };
}

const asSecurity = (v: string | null | undefined) =>
  (SMTP_SECURITY as readonly string[]).includes(v ?? "") ? (v as EmailSettings["security"]) : null;

/** Effective email settings for sending (cached config reads, 60 s). */
export async function emailSettings(): Promise<EmailSettings> {
  const e = env();
  const s = (key: string) => getConfigString(key, "").then((v) => v || null);
  const enabled = await getConfigBool(K.emailEnabled, false);
  const shared = {
    enabled,
    replyTo: await s(K.replyTo),
    defaultCc: list(await s(K.defaultCc)),
    defaultBcc: list(await s(K.defaultBcc)),
  };
  if (e.SMTP_HOST) {
    const from = e.SMTP_FROM ? parseFrom(e.SMTP_FROM) : null;
    const port = Number(e.SMTP_PORT ?? 587);
    return {
      ...shared,
      host: e.SMTP_HOST,
      port,
      security: asSecurity(e.SMTP_SECURITY) ?? (port === 465 ? "SSL" : "STARTTLS"),
      user: e.SMTP_USER ?? null,
      password: e.SMTP_PASSWORD ?? null,
      fromAddress: from?.address ?? e.SMTP_USER ?? null,
      fromName: from?.name ?? ((await s(K.fromName)) || "PDMS"),
      managedByEnv: true,
    };
  }
  const port = Number((await s(K.port)) ?? 587);
  return {
    ...shared,
    host: await s(K.host),
    port: Number.isFinite(port) ? port : 587,
    security: asSecurity(await s(K.security)) ?? "STARTTLS",
    user: await s(K.user),
    password: await s(K.password),
    fromAddress: await s(K.fromAddress),
    fromName: (await s(K.fromName)) || "PDMS",
    managedByEnv: false,
  };
}

export async function telegramSettings(): Promise<TelegramSettings> {
  const e = env();
  const stored = async (key: string) => (await getConfigString(key, "")) || null;
  return {
    enabled: await getConfigBool(K.telegramEnabled, false),
    botToken: e.TELEGRAM_BOT_TOKEN ?? (await stored(K.botToken)),
    defaultChatId: e.TELEGRAM_DEFAULT_CHAT_ID ?? (await stored(K.defaultChatId)),
    apiBase: ((await stored(K.apiBase)) ?? "https://api.telegram.org").replace(/\/+$/, ""),
    tokenFromEnv: !!e.TELEGRAM_BOT_TOKEN,
    chatFromEnv: !!e.TELEGRAM_DEFAULT_CHAT_ID,
  };
}

/** What is missing before a channel can send, or null when it is ready. */
export function emailProblem(s: EmailSettings): string | null {
  if (!s.host) return "No SMTP server is configured";
  if (!s.fromAddress) return "No sender address is configured";
  return null;
}
export function telegramProblem(s: TelegramSettings): string | null {
  return s.botToken ? null : "No Telegram bot token is configured";
}

// --- Settings screens --------------------------------------------------------

export async function getEmailSettingsDto() {
  const fresh = await readConfigFresh(Object.values(K));
  const eff = await effectiveFresh(fresh);
  return {
    enabled: fresh.get(K.emailEnabled) === "true",
    managedByEnv: eff.managedByEnv,
    host: eff.host,
    port: eff.port,
    security: eff.security,
    user: eff.user,
    passwordSet: !!eff.password,
    fromAddress: eff.fromAddress,
    fromName: eff.fromName,
    replyTo: fresh.get(K.replyTo) ?? null,
    defaultCc: fresh.get(K.defaultCc) ?? null,
    defaultBcc: fresh.get(K.defaultBcc) ?? null,
    problem: emailProblem(eff),
  };
}

/** Same as emailSettings() but from an uncached read, so the screen shows a save at once. */
async function effectiveFresh(fresh: Map<string, string | null>): Promise<EmailSettings> {
  const e = env();
  const g = (k: string) => fresh.get(k) || null;
  if (e.SMTP_HOST) {
    const base = await emailSettings();
    return { ...base, fromName: e.SMTP_FROM && parseFrom(e.SMTP_FROM).name ? base.fromName : g(K.fromName) || "PDMS" };
  }
  const port = Number(g(K.port) ?? 587);
  return {
    enabled: g(K.emailEnabled) === "true",
    host: g(K.host),
    port: Number.isFinite(port) ? port : 587,
    security: asSecurity(g(K.security)) ?? "STARTTLS",
    user: g(K.user),
    password: g(K.password),
    fromAddress: g(K.fromAddress),
    fromName: g(K.fromName) || "PDMS",
    replyTo: g(K.replyTo),
    defaultCc: list(g(K.defaultCc)),
    defaultBcc: list(g(K.defaultBcc)),
    managedByEnv: false,
  };
}

const emailList = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .refine((v) => !v || list(v).every((a) => z.string().email().safeParse(a).success), "Use email addresses separated by commas");

export const emailSettingsSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(200).nullable().optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  security: z.enum(SMTP_SECURITY).optional(),
  user: z.string().trim().max(200).nullable().optional(),
  /** undefined = keep the stored password; null or "" = clear it. */
  password: z.string().max(500).nullable().optional(),
  fromAddress: z.string().trim().email("Enter a valid email address").max(200).nullable().optional().or(z.literal("")),
  fromName: z.string().trim().max(100).nullable().optional(),
  replyTo: z.string().trim().email("Enter a valid email address").max(200).nullable().optional().or(z.literal("")),
  defaultCc: emailList,
  defaultBcc: emailList,
});

export async function updateEmailSettings(input: z.infer<typeof emailSettingsSchema>, actor: AuthUser, meta: RequestMeta) {
  const managed = !!env().SMTP_HOST;
  const n = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  const entries: Parameters<typeof writeConfig>[1] = [
    { key: K.emailEnabled, group: "EMAIL", value: String(input.enabled), description: "Send email notifications" },
    { key: K.fromName, group: "EMAIL", value: n(input.fromName), description: "Sender display name" },
    { key: K.replyTo, group: "EMAIL", value: n(input.replyTo), description: "Reply-To address" },
    { key: K.defaultCc, group: "EMAIL", value: n(input.defaultCc), description: "Copied on every email (comma-separated)" },
    { key: K.defaultBcc, group: "EMAIL", value: n(input.defaultBcc), description: "Blind-copied on every email (comma-separated)" },
  ];
  if (!managed) {
    entries.push(
      { key: K.host, group: "EMAIL", value: n(input.host), description: "SMTP server" },
      { key: K.port, group: "EMAIL", value: input.port ? String(input.port) : null, description: "SMTP port" },
      { key: K.security, group: "EMAIL", value: input.security ?? null, description: "STARTTLS, SSL or NONE" },
      { key: K.user, group: "EMAIL", value: n(input.user), description: "SMTP user name" },
      { key: K.fromAddress, group: "EMAIL", value: n(input.fromAddress), description: "Sender address" },
    );
    if (input.password !== undefined) {
      entries.push({ key: K.password, group: "EMAIL", value: input.password ? input.password : null, secret: true, description: "SMTP password (encrypted)" });
    }
  }
  await prisma.$transaction(async (tx) => {
    await writeConfig(tx, entries, actor.id);
    await audit(
      {
        action: "CONFIGURE",
        entityType: "EmailSettings",
        after: {
          ...Object.fromEntries(entries.filter((e) => !e.secret).map((e) => [e.key, e.value])),
          ...(input.password !== undefined && !managed ? { "EMAIL.SMTP_PASSWORD": input.password ? "changed" : "cleared" } : {}),
        },
      },
      meta,
      tx,
    );
  });
  return getEmailSettingsDto();
}

export async function getTelegramSettingsDto() {
  const fresh = await readConfigFresh(Object.values(K));
  const e = env();
  const token = e.TELEGRAM_BOT_TOKEN ?? fresh.get(K.botToken) ?? null;
  return {
    enabled: fresh.get(K.telegramEnabled) === "true",
    tokenSet: !!token,
    tokenFromEnv: !!e.TELEGRAM_BOT_TOKEN,
    defaultChatId: e.TELEGRAM_DEFAULT_CHAT_ID ?? fresh.get(K.defaultChatId) ?? null,
    chatFromEnv: !!e.TELEGRAM_DEFAULT_CHAT_ID,
    apiBase: fresh.get(K.apiBase) ?? null,
    problem: token ? null : "No Telegram bot token is configured",
  };
}

export const telegramSettingsSchema = z.object({
  enabled: z.boolean(),
  /** undefined = keep; null or "" = clear. */
  botToken: z
    .string()
    .trim()
    .max(200)
    .regex(/^(\d+:[\w-]+)?$/, "A bot token looks like 123456789:AA…")
    .nullable()
    .optional(),
  defaultChatId: z
    .string()
    .trim()
    .max(64)
    .regex(/^(-?\d+|@\w+)?$/, "Use a numeric chat ID (groups start with -) or @channelname")
    .nullable()
    .optional(),
  apiBase: z.string().trim().url().max(200).nullable().optional().or(z.literal("")),
});

export async function updateTelegramSettings(input: z.infer<typeof telegramSettingsSchema>, actor: AuthUser, meta: RequestMeta) {
  const e = env();
  const entries: Parameters<typeof writeConfig>[1] = [
    { key: K.telegramEnabled, group: "TELEGRAM", value: String(input.enabled), description: "Send Telegram notifications" },
    { key: K.apiBase, group: "TELEGRAM", value: input.apiBase || null, description: "Bot API base URL (default https://api.telegram.org)" },
  ];
  if (!e.TELEGRAM_DEFAULT_CHAT_ID && input.defaultChatId !== undefined) {
    entries.push({ key: K.defaultChatId, group: "TELEGRAM", value: input.defaultChatId || null, description: "Default group chat" });
  }
  if (!e.TELEGRAM_BOT_TOKEN && input.botToken !== undefined) {
    entries.push({ key: K.botToken, group: "TELEGRAM", value: input.botToken || null, secret: true, description: "Bot token (encrypted)" });
  }
  await prisma.$transaction(async (tx) => {
    await writeConfig(tx, entries, actor.id);
    await audit(
      {
        action: "CONFIGURE",
        entityType: "TelegramSettings",
        after: {
          ...Object.fromEntries(entries.filter((x) => !x.secret).map((x) => [x.key, x.value])),
          ...(input.botToken !== undefined && !e.TELEGRAM_BOT_TOKEN ? { "TELEGRAM.BOT_TOKEN": input.botToken ? "changed" : "cleared" } : {}),
        },
      },
      meta,
      tx,
    );
  });
  return getTelegramSettingsDto();
}
