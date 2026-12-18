import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { auditQueryService } from "@/server/modules/audit/audit-query.service";

export const dynamic = "force-dynamic";

/** GET /audit-logs/meta — actions and record types present in the trail, for the filters. */
export const GET = apiHandler({ permission: "audit:view" }, async () => ok(await auditQueryService.meta()));
