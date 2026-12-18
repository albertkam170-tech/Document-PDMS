import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { reports } from "@/server/modules/reports/report.service";

export const dynamic = "force-dynamic";

/** GET /reports — the reports this build offers. */
export const GET = apiHandler({ permission: "report:view" }, async () => ok(reports.list()));
