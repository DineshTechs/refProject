// Helper for setup-and-run.bat (Windows) — plain Node, no dependencies.
//   node scripts/local-setup.mjs env       create .env from .env.example with fresh secrets (only if .env is missing)
//   node scripts/local-setup.mjs usesdevdb exit 0 if DATABASE_URL points at the embedded dev database, else 1
//   node scripts/local-setup.mjs waitdb    wait (max 90 s) until the database port accepts connections
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";

const cmd = process.argv[2];

function readEnv() {
  if (!fs.existsSync(".env")) return {};
  const out = {};
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

if (cmd === "env") {
  if (fs.existsSync(".env")) {
    console.log(".env already exists - keeping it.");
    process.exit(0);
  }
  const port = 5433;
  const values = {
    DATABASE_URL: `postgresql://postgres:postgres@localhost:${port}/affiliate_dev`,
    SESSION_SECRET: crypto.randomBytes(48).toString("base64url"),
    ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  };
  let text = fs.readFileSync(".env.example", "utf8");
  for (const [k, v] of Object.entries(values)) {
    text = text.replace(new RegExp(`^${k}=.*$`, "m"), `${k}="${v}"`);
  }
  fs.writeFileSync(".env", text);
  console.log("Created .env with new secrets and the local database address.");
  process.exit(0);
}

if (cmd === "usesdevdb") {
  const url = readEnv().DATABASE_URL ?? "";
  process.exit(/@(localhost|127\.0\.0\.1):5433\//.test(url) ? 0 : 1);
}

if (cmd === "waitdb") {
  let url;
  try {
    url = new URL(readEnv().DATABASE_URL ?? "");
  } catch {
    console.error("DATABASE_URL in .env is missing or invalid.");
    process.exit(1);
  }
  const host = url.hostname;
  const port = Number(url.port || 5432);
  const deadline = Date.now() + 90_000;
  const tryOnce = () =>
    new Promise((resolve) => {
      const s = net.connect({ host, port }, () => {
        s.end();
        resolve(true);
      });
      s.on("error", () => resolve(false));
      s.setTimeout(2000, () => {
        s.destroy();
        resolve(false);
      });
    });
  while (Date.now() < deadline) {
    if (await tryOnce()) {
      console.log(`Database is reachable on ${host}:${port}.`);
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.error(`Database did not respond on ${host}:${port} within 90 seconds.`);
  process.exit(1);
}

console.error("Usage: node scripts/local-setup.mjs env|usesdevdb|waitdb");
process.exit(2);
