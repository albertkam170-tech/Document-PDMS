import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { emailSettingsSchema, getEmailSettingsDto, updateEmailSettings } from "@/server/modules/notifications/settings";

export const dynamic = "force-dynamic";

/** SMTP / Microsoft 365 settings. The password is never returned (passwordSet only). */
export const GET = apiHandler({ permission: ["notification:configure", "config:view"] }, async () => ok(await getEmailSettingsDto()));

export const PUT = apiHandler({ permission: "notification:configure" }, async ({ req, user, meta }) =>
  ok(await updateEmailSettings(await readJson(req, emailSettingsSchema), user, meta)),
);
