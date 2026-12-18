import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { stageService } from "@/server/modules/projects/stage.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "document:view" }, async ({ params, user }) =>
  ok(await stageService.documentMap(uuidParam(params.id), user)),
);
