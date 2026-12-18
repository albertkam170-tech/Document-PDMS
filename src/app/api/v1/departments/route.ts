import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createDepartmentSchema, departmentService } from "@/server/modules/departments/department.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: ["department:view", "user:view"] }, async () => ok(await departmentService.list()));

export const POST = apiHandler({ permission: "department:configure" }, async ({ req, user, meta }) =>
  created(await departmentService.create(await readJson(req, createDepartmentSchema), user, meta)),
);
