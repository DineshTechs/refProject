/**
 * Starts the background worker inside the Next.js server process when
 * RUN_WORKER_IN_PROCESS=true (default). For larger deployments set it to
 * false and run `npm run worker` as a separate process instead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.RUN_WORKER_IN_PROCESS === "false") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startWorker } = await import("@/lib/jobs/worker");
  startWorker({ label: "in-process" });
}
