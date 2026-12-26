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

const fs = require("node:fs");
const path = require("node:path");
const { createServer } = require("node:http");
const next = require("next");

process.env.NODE_ENV = "production";

// Use the config saved by `next build` instead of loading next.config.ts.
// Loading the .ts file starts Next's native SWC compiler just to read it, and
// that compiler starts one thread per CPU core and keeps them for the life of
// the process (192 threads on the shared server). Next's own standalone server
// starts the same way. Headers, redirects and rewrites are already compiled
// into .next, so nothing is lost.
if (!process.env.__NEXT_PRIVATE_STANDALONE_CONFIG) {
  try {
    const saved = require(path.join(__dirname, ".next", "required-server-files.json"));
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(saved.config);
  } catch (err) {
    console.warn("[server] .next/required-server-files.json not found, loading next.config.ts", err.message);
  }
}

const port = process.env.PORT || 3000;

// After a form action redirects, Next fetches the target page from this same
// server. Behind the host's HTTPS proxy it would try https:// on this plain
// HTTP port and log "failed to get redirect response ... wrong version number".
if (!process.env.__NEXT_PRIVATE_ORIGIN && /^\d+$/.test(String(port))) {
  process.env.__NEXT_PRIVATE_ORIGIN = `http://localhost:${port}`;
}

const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

// ---------------------------------------------------------------------------
// One copy at a time.
// Shared hosts (Passenger, LiteSpeed lsnode) start a new copy of the app after
// a restart, a git pull or an idle spell, but do not always stop the old one,
// so old copies pile up and use the plan's process limit. Each copy writes its
// process id to tmp/server.pid once it is serving; a copy that finds a newer
// copy's id there finishes its open requests and exits. A copy whose parent
// (the host's app manager) has gone away exits too. Set SINGLE_INSTANCE=false
// in the environment to turn this off.
// ---------------------------------------------------------------------------
const PID_FILE = path.join(__dirname, "tmp", "server.pid");
const CHECK_EVERY_MS = 30_000;
const DRAIN_LIMIT_MS = 30_000;
const singleInstance = process.env.SINGLE_INSTANCE !== "false";
const startPpid = process.ppid;
let server;
let open = 0;
let stopping = false;

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

function claimPidFile() {
  try {
    fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
    fs.writeFileSync(PID_FILE, String(process.pid));
  } catch (err) {
    console.error("[server] could not write", PID_FILE, err.message);
  }
}

function readPidFile() {
  try {
    return Number.parseInt(fs.readFileSync(PID_FILE, "utf8").trim(), 10) || 0;
  } catch {
    return 0;
  }
}

function shutdown(reason) {
  if (stopping) return;
  stopping = true;
  console.log(`[server] stopping (${reason}), pid ${process.pid}`);
  if (readPidFile() === process.pid) {
    try {
      fs.unlinkSync(PID_FILE);
    } catch {
      // already gone
    }
  }
  // Exit as soon as open requests finish, and never wait longer than the limit.
  setTimeout(() => process.exit(0), DRAIN_LIMIT_MS).unref();
  const exitWhenIdle = () => (open === 0 ? process.exit(0) : setTimeout(exitWhenIdle, 250));
  if (server) server.close();
  exitWhenIdle();
}

function watchForNewerCopy() {
  const timer = setInterval(() => {
    // Orphaned: the process that started this copy is gone.
    if (startPpid !== 1 && process.ppid !== startPpid) return shutdown("parent process exited");
    const owner = readPidFile();
    if (owner === process.pid) return;
    if (owner && isAlive(owner)) return shutdown(`newer copy ${owner} is serving`);
    claimPidFile(); // file missing or names a dead process
  }, CHECK_EVERY_MS);
  timer.unref();
}

if (!/--v8-pool-size/.test(process.env.NODE_OPTIONS || "")) {
  console.warn("[server] tip: set NODE_OPTIONS=--v8-pool-size=1 in Setup Node.js App to save 3 more threads");
}

for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(signal, () => shutdown(signal));
}

app
  .prepare()
  .then(() => {
    server = createServer((req, res) => {
      open++;
      res.on("close", () => open--);
      handle(req, res);
    });
    // Keep idle connections open longer than the proxy in front does (usually
    // 60 s). If this side closes first, the proxy can send a request on a
    // connection that is just closing and show visitors a 502.
    server.keepAliveTimeout = 75_000;
    server.headersTimeout = 80_000;
    server.listen(port, () => {
      console.log(`[server] ready on ${port}, pid ${process.pid}`);
      if (singleInstance) {
        claimPidFile();
        watchForNewerCopy();
      }
    });
  })
  .catch((err) => {
    console.error("[server] failed to start", err);
    process.exit(1);
  });
