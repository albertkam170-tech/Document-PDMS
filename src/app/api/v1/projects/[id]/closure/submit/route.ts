import { z } from "zod";
import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { closureService } from "@/server/modules/registers/closure.service";

type P = { id: string };

/** Starts the CLOSURE workflow when one is active; otherwise the sponsor decides via /closure/decision. */
export const POST = apiHandler<P>({ permission: "closure:submit" }, async ({ req, params, user, meta }) =>
  ok(await closureService.submit(uuidParam(params.id), await readOptionalJson(req, z.unknown()), user, meta)),
);
