import "server-only";
import nodemailer from "nodemailer";
import { emailProblem, emailSettings, telegramProblem, telegramSettings, type EmailSettings } from "./settings";

/*
 * Channel senders. Each returns normally on success and throws a
 * DeliveryError on failure; `permanent` errors are not retried (bad address,
 * chat not found, bot blocked), others are retried with backoff.
 */

export class DeliveryError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
    /** Seconds the remote side asked us to wait (Telegram 429). */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

// --- Email ------------------------------------------------------------------

type Transport = ReturnType<typeof nodemailer.createTransport>;
let cachedTransport: { key: string; transport: Transport } | null = null;

function transportFor(s: EmailSettings): Transport {
  // Rebuild the pooled transport whenever the connection settings change.
  const key = JSON.stringify([s.host, s.port, s.security, s.user, s.password]);
  if (cachedTransport?.key === key) return cachedTransport.transport;
  cachedTransport?.transport.close();
  const transport = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    host: s.host!,
    port: s.port,
    // SSL = implicit TLS (465). STARTTLS = upgrade required (587, Microsoft 365).
    secure: s.security === "SSL",
    requireTLS: s.security === "STARTTLS",
    ignoreTLS: s.security === "NONE",
    auth: s.user ? { user: s.user, pass: s.password ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    tls: { minVersion: "TLSv1.2" },
  });
  cachedTransport = { key, transport };
  return transport;
}

export type EmailMessage = { to: string; cc?: string[]; bcc?: string[]; subject: string; html: string; text: string };

export async function sendEmail(msg: EmailMessage, settings?: EmailSettings) {
  const s = settings ?? (await emailSettings());
  const problem = emailProblem(s);
  if (problem) throw new DeliveryError(problem, false);
  try {
    await transportFor(s).sendMail({
      from: { name: s.fromName, address: s.fromAddress! },
      to: msg.to,
      cc: msg.cc?.length ? msg.cc : undefined,
      bcc: msg.bcc?.length ? msg.bcc : undefined,
      replyTo: s.replyTo ?? undefined,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    });
  } catch (err) {
    const e = err as { responseCode?: number; code?: string; message?: string };
    // 5xx from the server (mailbox unknown, relay denied, auth failed) will not fix itself.
    const permanent = typeof e.responseCode === "number" && e.responseCode >= 500 && e.code !== "ETIMEDOUT";
    throw new DeliveryError(`SMTP: ${e.message ?? String(err)}`.slice(0, 1000), permanent);
  }
}

/** Opens a connection and authenticates without sending anything. */
export async function verifyEmail(settings?: EmailSettings) {
  const s = settings ?? (await emailSettings());
  const problem = emailProblem(s);
  if (problem) throw new DeliveryError(problem, false);
  try {
    await transportFor(s).verify();
  } catch (err) {
    throw new DeliveryError(`SMTP: ${(err as Error).message}`.slice(0, 1000), false);
  }
}

// --- Telegram ---------------------------------------------------------------

type TelegramResponse<T> = { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };

async function telegramCall<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const s = await telegramSettings();
  const problem = telegramProblem(s);
  if (problem) throw new DeliveryError(problem, false);
  const redact = (text: string) => text.split(s.botToken!).join("[token]");
  let res: Response;
  try {
    res = await fetch(`${s.apiBase}/bot${s.botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    const cause = (err as { cause?: { code?: string } }).cause?.code;
    throw new DeliveryError(redact(`Telegram: ${(err as Error).message}${cause ? ` (${cause})` : ""}`), false);
  }
  const json = (await res.json().catch(() => null)) as TelegramResponse<T> | null;
  if (res.ok && json?.ok) return json.result as T;
  const code = json?.error_code ?? res.status;
  const description = redact(json?.description ?? `HTTP ${res.status}`);
  if (code === 429) throw new DeliveryError(`Telegram: ${description}`, false, json?.parameters?.retry_after);
  // 400 chat not found / 403 bot blocked or kicked / 401 bad token: retrying will not help.
  throw new DeliveryError(`Telegram: ${description}`, code >= 400 && code < 500);
}

export async function sendTelegram(chatId: string, text: string) {
  // Telegram's limit is 4096 characters per message.
  await telegramCall("sendMessage", { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true });
}

/** Bot identity, to check the token. */
export const telegramGetMe = () => telegramCall<{ id: number; username: string; first_name: string }>("getMe", {});

type Update = {
  message?: { chat: TgChat; from?: { first_name?: string; username?: string } };
  my_chat_member?: { chat: TgChat };
  channel_post?: { chat: TgChat };
};
type TgChat = { id: number; type: string; title?: string; username?: string; first_name?: string; last_name?: string };

/**
 * Chats that recently wrote to the bot (or added it to a group). Helps an
 * administrator find chat IDs. Fails while a webhook is set on the bot.
 */
export async function telegramRecentChats() {
  const updates = await telegramCall<Update[]>("getUpdates", { limit: 100, allowed_updates: ["message", "my_chat_member", "channel_post"] });
  const chats = new Map<string, { chatId: string; type: string; name: string }>();
  for (const u of updates) {
    const c = u.message?.chat ?? u.my_chat_member?.chat ?? u.channel_post?.chat;
    if (!c) continue;
    const name = c.title ?? ([c.first_name, c.last_name].filter(Boolean).join(" ") || (c.username ? `@${c.username}` : String(c.id)));
    chats.set(String(c.id), { chatId: String(c.id), type: c.type, name });
  }
  return [...chats.values()];
}
