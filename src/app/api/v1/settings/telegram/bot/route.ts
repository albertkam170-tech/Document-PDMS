import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { DeliveryError, telegramGetMe, telegramRecentChats } from "@/server/modules/notifications/channels";

export const dynamic = "force-dynamic";

/** Checks the token (bot name) and lists chats that recently messaged the bot, to find chat IDs. */
export const GET = apiHandler(
  { permission: "notification:configure", rateLimit: { name: "telegram-bot", limit: 20, windowMs: 60_000, by: "user" } },
  async () => {
    try {
      const bot = await telegramGetMe();
      const chats = await telegramRecentChats().catch((e: unknown) => ({ error: e instanceof DeliveryError ? e.message : "Could not read updates" }));
      return ok({ ok: true, bot: { username: bot.username, name: bot.first_name }, chats: Array.isArray(chats) ? chats : [], chatsError: Array.isArray(chats) ? null : chats.error });
    } catch (err) {
      return ok({ ok: false, error: err instanceof DeliveryError ? err.message : "Could not reach Telegram", bot: null, chats: [], chatsError: null });
    }
  },
);
