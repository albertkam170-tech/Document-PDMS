import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { closureService } from "@/server/modules/registers/closure.service";

type P = { id: string };

/** Archives the project after closure approval (read-only from then on). */
export const POST = apiHandler<P>({ permission: "closure:approve" }, async ({ params, user, meta }) =>
  ok(await closureService.archive(uuidParam(params.id), user, meta)),
);
