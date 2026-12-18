import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createRoleSchema } from "@/server/modules/roles/role.schema";
import { roleService } from "@/server/modules/roles/role.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "role:view" }, async () => ok(await roleService.list()));

export const POST = apiHandler({ permission: "role:configure" }, async ({ req, user, meta }) =>
  created(await roleService.create(await readJson(req, createRoleSchema), user, meta)),
);
