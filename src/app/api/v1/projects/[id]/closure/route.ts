import { z } from "zod";
import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { closureService } from "@/server/modules/registers/closure.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "closure:view" }, async ({ params, user }) => ok(await closureService.get(uuidParam(params.id), user)));

export const PUT = apiHandler<P>({ permission: "closure:edit" }, async ({ req, params, user, meta }) =>
  ok(await closureService.update(uuidParam(params.id), await readJson(req, z.unknown()), user, meta)),
);
