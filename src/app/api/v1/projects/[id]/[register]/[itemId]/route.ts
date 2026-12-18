import { z } from "zod";
import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { registerFor } from "@/server/modules/registers/registers";

type P = { id: string; register: string; itemId: string };

export const GET = apiHandler<P>({}, async ({ params, user }) =>
  ok(await registerFor(params.register).get(uuidParam(params.id), uuidParam(params.itemId, "itemId"), user)),
);

export const PUT = apiHandler<P>({}, async ({ req, params, user, meta }) => {
  const engine = registerFor(params.register);
  return ok(await engine.update(uuidParam(params.id), uuidParam(params.itemId, "itemId"), await readJson(req, z.unknown()), user, meta));
});

export const DELETE = apiHandler<P>({}, async ({ params, user, meta }) => {
  await registerFor(params.register).remove(uuidParam(params.id), uuidParam(params.itemId, "itemId"), user, meta);
  return noContent();
});
