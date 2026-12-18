import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { roleService } from "@/server/modules/roles/role.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "role:view" }, async () => ok(await roleService.permissionCatalog()));
