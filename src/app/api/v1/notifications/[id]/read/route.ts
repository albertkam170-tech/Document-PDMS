import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

type P = { id: string };

export const POST = apiHandler<P>({}, async ({ params, user }) => ok(await notifications.markRead(uuidParam(params.id), user)));
