/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Startup file for shared hosting (cPanel "Setup Node.js App", LiteSpeed,
 * Passenger). The host starts this file and passes the address to listen on
 * in PORT (a port number or a socket path), so it must be used as is.
 * It serves the prebuilt .next folder; it never builds.
 */

// Shared hosts (CloudLinux) count every thread toward the "Running Processes"
// limit. By default Node, the database engine and native modules start about
// one thread per CPU core, which on a big shared server is far over the limit.
// These caps keep the whole app to a few threads. They must be set before
// anything else loads; values already set in the environment win.
const LOW_THREAD_DEFAULTS = {
  UV_THREADPOOL_SIZE: "2", // libuv pool (file system, DNS, password hashing)
  TOKIO_WORKER_THREADS: "1", // Prisma query engine
  RAYON_NUM_THREADS: "1", // Rust data-parallel pools
  NEXT_TELEMETRY_DISABLED: "1",
};
for (const [key, value] of Object.entries(LOW_THREAD_DEFAULTS)) {
  if (!process.env[key]) process.env[key] = value;
}

const { createServer } = require("node:http");
const next = require("next");

process.env.NODE_ENV = "production";
const port = process.env.PORT || 3000;
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    createServer((req, res) => handle(req, res)).listen(port, () => {
      console.log(`[server] ready on ${port}`);
    });
  })
  .catch((err) => {
    console.error("[server] failed to start", err);
    process.exit(1);
  });
