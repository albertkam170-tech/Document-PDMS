import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { jobs } from "@/server/jobs/jobs.service";

type P = { job: string };

/** POST /jobs/reminder-scan/run or /jobs/delivery/run — runs the job now, in this request. */
export const POST = apiHandler<P>(
  { permission: "notification:configure", rateLimit: { name: "job-run", limit: 6, windowMs: 60_000, by: "user" } },
  async ({ params, user, meta }) => ok(await jobs.run(params.job, user, meta)),
);
