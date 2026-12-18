import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { controls } from "@/server/modules/registers/project-controls.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "budget:view" }, async ({ params, user }) => ok(await controls.costSummary(uuidParam(params.id), user)));
