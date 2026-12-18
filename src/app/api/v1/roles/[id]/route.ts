import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateRoleSchema } from "@/server/modules/roles/role.schema";
import { roleService } from "@/server/modules/roles/role.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "role:view" }, async ({ params }) => ok(await roleService.get(uuidParam(params.id))));

export const PUT = apiHandler<P>({ permission: "role:configure" }, async ({ req, params, user, meta }) =>
  ok(await roleService.update(uuidParam(params.id), await readJson(req, updateRoleSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "role:configure" }, async ({ params, user, meta }) => {
  await roleService.remove(uuidParam(params.id), user, meta);
  return noContent();
});
