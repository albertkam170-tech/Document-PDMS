import { apiHandler } from "@/server/http/handler";
import { reports } from "@/server/modules/reports/report.service";

export const dynamic = "force-dynamic";

type P = { name: string };

/** GET /reports/:name/export?format=xlsx|csv — same filters as the report; audited. */
export const GET = apiHandler<P>(
  { permission: "report:download", rateLimit: { name: "report-export", limit: 20, windowMs: 60_000, by: "user" } },
  async ({ req, params, user, meta }) => reports.export(params.name, user, req.nextUrl.searchParams, meta),
);
