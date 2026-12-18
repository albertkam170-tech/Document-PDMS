import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: ["notification:configure", "audit:view"] }, async ({ params }) => ok(await notifications.log(uuidParam(params.id))));
