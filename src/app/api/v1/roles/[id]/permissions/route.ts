import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { setRolePermissionsSchema } from "@/server/modules/roles/role.schema";
import { roleService } from "@/server/modules/roles/role.service";

type P = { id: string };

/** Replaces all grants of the role. */
export const PUT = apiHandler<P>({ permission: "role:configure" }, async ({ req, params, user, meta }) =>
  ok(await roleService.setPermissions(uuidParam(params.id), await readJson(req, setRolePermissionsSchema), user, meta)),
);
