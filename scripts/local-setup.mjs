// Helper for setup-and-run.bat (Windows) — plain Node, no dependencies.
//   node scripts/local-setup.mjs env    create .env from .env.example with fresh secrets (only if .env is missing).
//                                       The MongoDB connection string is read from the MONGODB_URI environment variable.
//   node scripts/local-setup.mjs check  exit 0 if .env has a MongoDB DATABASE_URL, else print why and exit 1
import crypto from "node:crypto";
import fs from "node:fs";

const cmd = process.argv[2];

/** Adds a database name ("affiliate") when the connection string has none. */
export function withDatabaseName(uri) {
  const u = uri.trim().replace(/^"|"$/g, "");
  const m = u.match(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(\/[^?]*)?(\?.*)?$/);
  if (!m) return null;
  const path = m[2] && m[2] !== "/" ? m[2] : "/affiliate";
  return `${m[1]}${path}${m[3] ?? "?retryWrites=true&w=majority"}`;
}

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
  const uri = withDatabaseName(process.env.MONGODB_URI ?? "");
  if (!uri) {
    console.error("That is not a MongoDB connection string. It should start with mongodb+srv:// or mongodb://");
    process.exit(1);
  }
  const values = {
    DATABASE_URL: uri,
    SESSION_SECRET: crypto.randomBytes(48).toString("base64url"),
    ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  };
  let text = fs.readFileSync(".env.example", "utf8");
  for (const [k, v] of Object.entries(values)) {
    text = text.replace(new RegExp(`^${k}=.*$`, "m"), () => `${k}="${v}"`);
  }
  fs.writeFileSync(".env", text);
  console.log("Created .env with your MongoDB connection and new secrets.");
  process.exit(0);
}

if (cmd === "check") {
  const url = readEnv().DATABASE_URL ?? "";
  if (/^mongodb(\+srv)?:\/\//.test(url)) process.exit(0);
  console.error("DATABASE_URL in .env must be a MongoDB connection string (mongodb+srv://...). Edit .env and run this file again.");
  process.exit(1);
}

if (cmd) {
  console.error("Usage: node scripts/local-setup.mjs env|check");
  process.exit(2);
}
