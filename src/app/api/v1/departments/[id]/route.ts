import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { departmentService, updateDepartmentSchema } from "@/server/modules/departments/department.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: ["department:view", "user:view"] }, async ({ params }) =>
  ok(await departmentService.get(uuidParam(params.id))),
);

export const PUT = apiHandler<P>({ permission: "department:configure" }, async ({ req, params, user, meta }) =>
  ok(await departmentService.update(uuidParam(params.id), await readJson(req, updateDepartmentSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "department:configure" }, async ({ params, user, meta }) => {
  await departmentService.remove(uuidParam(params.id), user, meta);
  return noContent();
});
