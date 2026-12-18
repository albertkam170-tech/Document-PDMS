import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { reports } from "@/server/modules/reports/report.service";

export const dynamic = "force-dynamic";

/** GET /reports/executive-summary — KPI cards and chart series for the dashboard (filters: departmentId, categoryId, managerId, status). */
export const GET = apiHandler({ permission: "dashboard:view" }, async ({ req, user }) => ok(await reports.executive(user, req.nextUrl.searchParams)));
