import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { reports } from "@/server/modules/reports/report.service";

export const dynamic = "force-dynamic";

type P = { name: string };

/** GET /reports/:name — project-summary, document-status, workflow-performance or project-overdue. */
export const GET = apiHandler<P>({ permission: "report:view" }, async ({ req, params, user }) => ok(await reports.run(params.name, user, req.nextUrl.searchParams)));
