import { apiHandler } from "@/server/http/handler";
import { paginated } from "@/server/http/response";
import { auditQueryService } from "@/server/modules/audit/audit-query.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "audit:view" }, async ({ req }) => {
  const { data, meta } = await auditQueryService.listLoginHistory(req.nextUrl.searchParams);
  return paginated(data, meta);
});
