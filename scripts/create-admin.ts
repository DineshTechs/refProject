/**
 * Creates or resets an admin account.
 *   npm run admin:create -- --email you@example.com --name "Your Name" [--role OWNER|ADMIN|EDITOR] (CUSTOM accounts are set up on the Team page)
 * In a terminal the password is always asked for (twice). ADMIN_PASSWORD from .env
 * is used only when there is no terminal (CI, scripts). Resetting also clears any
 * sign-in lockout for that email.
 */
import "dotenv/config";
import readline from "node:readline/promises";
import { hash } from "@node-rs/argon2";
import type { AdminRole } from "@prisma/client";
import { createClient } from "../src/lib/prisma-client";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = (arg("email") ?? process.env.ADMIN_EMAIL)?.trim().toLowerCase();
  const name = arg("name") ?? "Admin";
  const role = (arg("role") ?? "OWNER") as AdminRole;
  if (!email) throw new Error("--email is required");
  let password: string | undefined;
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question("New password (12+ characters, letters and numbers): ");
    const again = await rl.question("Type it again: ");
    rl.close();
    if (password !== again) throw new Error("The two passwords do not match. Nothing was changed.");
  } else {
    password = process.env.ADMIN_PASSWORD;
    if (!password) throw new Error("No terminal to ask for a password: set ADMIN_PASSWORD.");
  }
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error("Password must be 12+ characters with letters and numbers. Nothing was changed.");
  }
  const db = createClient();
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await db.admin.upsert({
    where: { email },
    create: { email, name, role, passwordHash },
    update: { passwordHash, isActive: true, failedLogins: 0, lockedUntil: null },
  });
  // Clear the per-email sign-in rate limit so the new password works right away.
  await db.rateLimitBucket.deleteMany({ where: { key: `login:email:${email}` } });
  await db.$disconnect();
  console.log(`Admin ${email} is ready.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
