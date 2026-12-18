import { z } from "zod";
import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { controls } from "@/server/modules/registers/project-controls.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "schedule:view" }, async ({ params, user }) => ok(await controls.baselines(uuidParam(params.id), user)));

/** Freezes the current plan as the next baseline version. */
export const POST = apiHandler<P>({ permission: "schedule:submit" }, async ({ req, params, user, meta }) =>
  created(await controls.createBaseline(uuidParam(params.id), await readOptionalJson(req, z.unknown()), user, meta)),
);
