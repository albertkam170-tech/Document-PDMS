import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { created, paginated } from "@/server/http/response";
import { registerFor } from "@/server/modules/registers/registers";
import { z } from "zod";

type P = { id: string; register: string };

/**
 * Project registers: tasks, milestones, requirements, budgets, costs, risks,
 * issues, change-requests, decisions, status-reports, lessons-learned.
 * Permissions are checked per register inside the engine.
 */
export const GET = apiHandler<P>({}, async ({ req, params, user }) => {
  const { data, meta } = await registerFor(params.register).list(uuidParam(params.id), req.nextUrl.searchParams, user);
  return paginated(data, meta);
});

export const POST = apiHandler<P>({}, async ({ req, params, user, meta }) => {
  const engine = registerFor(params.register);
  return created(await engine.create(uuidParam(params.id), await readJson(req, z.unknown()), user, meta));
});
