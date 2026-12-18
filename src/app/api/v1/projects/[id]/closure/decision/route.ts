import { z } from "zod";
import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { closureService } from "@/server/modules/registers/closure.service";

type P = { id: string };

/** `{ decision: "APPROVE" | "RETURN", comment? }` (comment required to return). */
export const POST = apiHandler<P>({ permission: "closure:approve" }, async ({ req, params, user, meta }) =>
  ok(await closureService.decide(uuidParam(params.id), await readJson(req, z.unknown()), user, meta)),
);
