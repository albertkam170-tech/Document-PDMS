/*
 * Background worker: reminder scan, notification delivery with retry, and
 * workflow escalations. Run with `npm run worker`; in production, one or
 * more ECS tasks from the same image with the command overridden to
 * `node --conditions=react-server --import tsx src/worker/index.ts`, and the
 * web tasks started with JOBS_EMBEDDED=false.
 *
 * Several workers can run side by side: deliveries are claimed with
 * FOR UPDATE SKIP LOCKED and scans with an advisory lock.
 */
import { prisma } from "@/server/db/prisma";
import { env } from "@/server/config/env";
import { startScheduler, stopScheduler } from "@/server/jobs/scheduler";

env(); // fail fast on a bad environment
startScheduler("worker");

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(JSON.stringify({ level: "info", component: "worker", msg: `received ${signal}, stopping` }));
  await stopScheduler();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
