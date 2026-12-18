import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { getTelegramSettingsDto, telegramSettingsSchema, updateTelegramSettings } from "@/server/modules/notifications/settings";

export const dynamic = "force-dynamic";

/** Telegram bot settings. The token is never returned (tokenSet only). */
export const GET = apiHandler({ permission: ["notification:configure", "config:view"] }, async () => ok(await getTelegramSettingsDto()));

export const PUT = apiHandler({ permission: "notification:configure" }, async ({ req, user, meta }) =>
  ok(await updateTelegramSettings(await readJson(req, telegramSettingsSchema), user, meta)),
);
