import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { stageService } from "@/server/modules/projects/stage.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "lifecycle:view" }, async ({ params, user }) =>
  ok(await stageService.list(uuidParam(params.id), user)),
);

/** Adds stages for lifecycle stages activated after the project was created. */
export const POST = apiHandler<P>({ permission: "lifecycle:edit" }, async ({ params, user, meta }) =>
  ok(await stageService.sync(uuidParam(params.id), user, meta)),
);
