/**
 * Starts the background scheduler inside the web process when
 * JOBS_EMBEDDED=true (default in development, see env.ts). In production the
 * separate worker (`npm run worker`) does this and the web tasks set
 * JOBS_EMBEDDED=false.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { jobsEmbedded } = await import("@/server/config/env");
  if (!jobsEmbedded()) return;
  const { startScheduler } = await import("@/server/jobs/scheduler");
  startScheduler("embedded");
}
