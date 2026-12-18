import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { updateSystemParametersSchema } from "@/server/modules/admin/admin.schema";
import { systemParameters } from "@/server/modules/admin/system-parameters";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "config:view" }, async () => ok(await systemParameters.list()));

/** Body: { values: { "<key>": value | null } }. null returns a parameter to its default. */
export const PUT = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  ok(await systemParameters.update((await readJson(req, updateSystemParametersSchema)).values, user, meta)),
);
