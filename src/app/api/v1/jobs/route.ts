import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { jobs, jobSettingsSchema } from "@/server/jobs/jobs.service";

export const dynamic = "force-dynamic";

/** Scheduler heartbeat, queue size, settings and the latest reminder scans. */
export const GET = apiHandler({ permission: "notification:configure" }, async () => ok(await jobs.status()));

export const PUT = apiHandler({ permission: "notification:configure" }, async ({ req, user, meta }) =>
  ok(await jobs.updateSettings(await readJson(req, jobSettingsSchema), user, meta)),
);
