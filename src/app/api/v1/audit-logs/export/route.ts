import { apiHandler } from "@/server/http/handler";
import { reports } from "@/server/modules/reports/report.service";

export const dynamic = "force-dynamic";

/** GET /audit-logs/export?format=xlsx|csv — same filters as /audit-logs; at most 50,000 rows; audited. */
export const GET = apiHandler(
  { permission: "audit:view", rateLimit: { name: "audit-export", limit: 10, windowMs: 60_000, by: "user" } },
  async ({ req, user, meta }) => reports.exportAudit(user, req.nextUrl.searchParams, meta),
);
