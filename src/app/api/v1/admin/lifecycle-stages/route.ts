import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createLifecycleStageSchema } from "@/server/modules/admin/admin.schema";
import { lifecycleAdmin } from "@/server/modules/admin/lifecycle-admin.service";

export const dynamic = "force-dynamic";

/** All stages, active or not, with usage counts. */
export const GET = apiHandler({ permission: "config:view" }, async () => ok(await lifecycleAdmin.listStages()));

export const POST = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  created(await lifecycleAdmin.createStage(await readJson(req, createLifecycleStageSchema), user, meta)),
);
