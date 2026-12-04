/**
 * Standalone background worker (import queue, Amazon data refresh, housekeeping).
 *   npm run worker
 * Run with RUN_WORKER_IN_PROCESS=false on the web servers when using this.
 */
import "dotenv/config";
import { startWorker } from "../src/lib/jobs/worker";

startWorker({ label: "standalone" });
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
