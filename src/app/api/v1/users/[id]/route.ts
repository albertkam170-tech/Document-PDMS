import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateUserSchema } from "@/server/modules/users/user.schema";
import { userService } from "@/server/modules/users/user.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "user:view" }, async ({ params }) => ok(await userService.get(uuidParam(params.id))));

export const PUT = apiHandler<P>({ permission: "user:edit" }, async ({ req, params, user, meta }) =>
  ok(await userService.update(uuidParam(params.id), await readJson(req, updateUserSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "user:delete" }, async ({ params, user, meta }) => {
  await userService.remove(uuidParam(params.id), user, meta);
  return noContent();
});
