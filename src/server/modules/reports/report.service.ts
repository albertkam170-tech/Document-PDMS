import "server-only";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import type { AuthUser } from "@/server/auth/session";
import { badRequest } from "@/server/http/errors";
import { auditQueryService } from "@/server/modules/audit/audit-query.service";
import { getConfigString } from "@/server/modules/config/config.service";
import { executiveSummary } from "./executive";
import { exportName, fileResponse, toCsv, toXlsx, type ExportFormat } from "./export";
import { reportList, runReport, type Report } from "./reports";

function formatOf(params: URLSearchParams): ExportFormat {
  const f = (params.get("format") ?? "xlsx").toLowerCase();
  if (f !== "csv" && f !== "xlsx") throw badRequest('"format" must be csv or xlsx', { field: "format" });
  return f;
}

async function sendFile(r: Report, format: ExportFormat, actor: AuthUser, meta: RequestMeta) {
  const body = format === "csv" ? toCsv(r) : await toXlsx(r, `${actor.fullName} <${actor.email}>`, await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta"));
  // Exports leave the system, so each one is on the audit trail.
  await audit({ action: "EXPORT", entityType: "Report", entityId: r.name, after: { format, rows: r.rows.length, truncated: r.truncated, filters: r.filters } }, { ...meta, userId: actor.id });
  return fileResponse(body, exportName(r.name, format), format);
}

export const reports = {
  list: reportList,
  executive: executiveSummary,
  run: (name: string, actor: AuthUser, params: URLSearchParams) => runReport(name, actor, params),

  async export(name: string, actor: AuthUser, params: URLSearchParams, meta: RequestMeta) {
    const format = formatOf(params);
    return sendFile(await runReport(name, actor, params), format, actor, meta);
  },

  async exportAudit(actor: AuthUser, params: URLSearchParams, meta: RequestMeta) {
    const format = formatOf(params);
    return sendFile(await auditQueryService.exportReport(params), format, actor, meta);
  },
};
