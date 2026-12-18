import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications, telegramChatSchema } from "@/server/modules/notifications/notification.service";

export const dynamic = "force-dynamic";

/** The signed-in user's own delivery settings (email shown, Telegram chat ID editable). */
export const GET = apiHandler({}, async ({ user }) => ok(await notifications.mySettings(user)));

export const PUT = apiHandler({}, async ({ req, user, meta }) => ok(await notifications.setMyTelegram(await readJson(req, telegramChatSchema), user, meta)));
