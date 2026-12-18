import { prisma } from "@/server/db/prisma";
import { apiHandler } from "@/server/http/handler";
import { errorResponse, ok } from "@/server/http/response";

export const dynamic = "force-dynamic";

/** Liveness + PostgreSQL connectivity. Public, used by the AWS load balancer health check. */
export const GET = apiHandler({ auth: false }, async ({ requestId }) => {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1 AS ok`;
    return ok({ status: "ok", database: "up", latencyMs: Date.now() - started, time: new Date().toISOString() });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", requestId, msg: "Database health check failed", error: (err as Error).message }));
    return errorResponse(503, "DATABASE_UNAVAILABLE", "Database is not reachable", undefined, requestId);
  }
});
