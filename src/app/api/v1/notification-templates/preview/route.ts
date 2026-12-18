import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notificationTemplates, previewSchema } from "@/server/modules/notifications/template.service";

/** Renders an unsaved template with sample values. */
export const POST = apiHandler({ permission: "notification:configure" }, async ({ req }) => ok(notificationTemplates.preview(await readJson(req, previewSchema))));
