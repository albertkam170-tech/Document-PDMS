import { apiHandler, readJson } from "@/server/http/handler";
import { created, paginated } from "@/server/http/response";
import { createUserSchema } from "@/server/modules/users/user.schema";
import { userService } from "@/server/modules/users/user.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "user:view" }, async ({ req }) => {
  const { data, meta } = await userService.list(req.nextUrl.searchParams);
  return paginated(data, meta);
});

export const POST = apiHandler({ permission: "user:create" }, async ({ req, user, meta }) => {
  return created(await userService.create(await readJson(req, createUserSchema), user, meta));
});
