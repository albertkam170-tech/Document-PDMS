import "server-only";
import { hostname } from "node:os";
import { prisma } from "@/server/db/prisma";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { drainQueue } from "@/server/modules/notifications/delivery";
import { runReminderScan } from "./job-runs";

/*
 * Background scheduler. Runs in the worker process (`npm run worker`, one or
 * more ECS tasks in production) or inside the web process when
 * JOBS_EMBEDDED=true (the default in development). Loops:
 *   - delivery: every JOBS.DELIVERY_POLL_SECONDS (default 10), and soon after
 *     a request queues a message in this process;
 *   - reminder scan: checked every minute, runs every JOBS.REMINDER_SCAN_MINUTES;
 *   - heartbeat: every minute to SystemConfigurations JOBS.WORKER_HEARTBEAT,
 *     so Administration can show whether a scheduler is alive.
 * State lives on globalThis so a dev hot reload cannot start a second copy.
 */

type State = { mode: string; startedAt: Date; timers: NodeJS.Timeout[]; delivering: boolean; scanning: boolean; stopped: boolean };
const g = globalThis as { __pdmsScheduler?: State; __pdmsKickDelivery?: () => void };

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level: "info", component: "scheduler", msg, ...extra }));
const logError = (msg: string, err: unknown) =>
  console.error(JSON.stringify({ level: "error", component: "scheduler", msg, error: (err as Error)?.message ?? String(err) }));

export const schedulerState = () => g.__pdmsScheduler ?? null;

export function startScheduler(mode: "embedded" | "worker") {
  if (g.__pdmsScheduler && !g.__pdmsScheduler.stopped) return g.__pdmsScheduler;
  const state: State = { mode, startedAt: new Date(), timers: [], delivering: false, scanning: false, stopped: false };
  g.__pdmsScheduler = state;

  const deliver = async () => {
    if (state.delivering || state.stopped) return;
    state.delivering = true;
    try {
      const s = await drainQueue();
      if (s.claimed) log("delivery", { ...s });
    } catch (err) {
      logError("delivery failed", err);
    } finally {
      state.delivering = false;
    }
  };

  const scan = async () => {
    if (state.scanning || state.stopped) return;
    state.scanning = true;
    try {
      const run = await runReminderScan("SCHEDULE");
      if (run) log("reminder scan", { status: run.status, summary: run.summary, error: run.errorMessage });
      if (run?.status === "SUCCEEDED") void deliver();
    } catch (err) {
      logError("reminder scan failed", err);
    } finally {
      state.scanning = false;
    }
  };

  const heartbeat = async () => {
    try {
      const value = JSON.stringify({ host: hostname(), mode, pid: process.pid, at: new Date().toISOString(), since: state.startedAt.toISOString() });
      await prisma.systemConfiguration.upsert({
        where: { key: "JOBS.WORKER_HEARTBEAT" },
        update: { value },
        create: { key: "JOBS.WORKER_HEARTBEAT", group: "JOBS", value, description: "Last sign of life from a background scheduler (written by the scheduler)" },
      });
    } catch (err) {
      logError("heartbeat failed", err);
    }
  };

  // setTimeout chains (not setInterval) so a slow run never overlaps itself
  // and a changed poll interval applies from the next tick.
  const loop = (fn: () => Promise<void>, nextMs: () => Promise<number>, firstMs: number) => {
    const tick = async () => {
      if (state.stopped) return;
      await fn();
      if (state.stopped) return;
      state.timers.push(setTimeout(tick, await nextMs().catch(() => 60_000)));
    };
    state.timers.push(setTimeout(tick, firstMs));
  };
  loop(deliver, async () => Math.max(2, await getConfigNumber("JOBS.DELIVERY_POLL_SECONDS", 10)) * 1000, 3_000);
  loop(scan, async () => 60_000, 15_000);
  loop(heartbeat, async () => 60_000, 1_000);
  g.__pdmsKickDelivery = () => void deliver();
  log("started", { mode, pid: process.pid });
  return state;
}

export async function stopScheduler() {
  const s = g.__pdmsScheduler;
  if (!s) return;
  s.stopped = true;
  s.timers.forEach(clearTimeout);
  g.__pdmsKickDelivery = undefined;
  // Let a send in flight finish (bounded).
  for (let i = 0; i < 50 && (s.delivering || s.scanning); i++) await new Promise((r) => setTimeout(r, 200));
  log("stopped", { mode: s.mode });
}
