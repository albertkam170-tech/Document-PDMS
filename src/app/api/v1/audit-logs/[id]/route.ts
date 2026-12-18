import { apiHandler, uuidParam } from "@/server/http/handler";
import { notFound } from "@/server/http/errors";
import { ok } from "@/server/http/response";
import { auditQueryService } from "@/server/modules/audit/audit-query.service";

export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "audit:view" }, async ({ params }) => {
  const row = await auditQueryService.getAuditLog(uuidParam(params.id));
  if (!row) throw notFound("Audit entry");
  return ok(row);
});
