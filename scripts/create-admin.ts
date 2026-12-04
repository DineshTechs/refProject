/**
 * Creates or resets an admin account.
 *   npm run admin:create -- --email you@example.com --name "Your Name" [--role OWNER|ADMIN|EDITOR]
 * The password is read from ADMIN_PASSWORD, or prompted interactively.
 */
import "dotenv/config";
import readline from "node:readline/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient, type AdminRole } from "../src/generated/prisma/client";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = (arg("email") ?? process.env.ADMIN_EMAIL)?.trim().toLowerCase();
  const name = arg("name") ?? "Admin";
  const role = (arg("role") ?? "OWNER") as AdminRole;
  if (!email) throw new Error("--email is required");
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question("Password (12+ chars, letters and numbers): ");
    rl.close();
  }
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error("Password must be 12+ characters with letters and numbers.");
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await db.admin.upsert({
    where: { email },
    create: { email, name, role, passwordHash },
    update: { passwordHash, isActive: true, failedLogins: 0, lockedUntil: null },
  });
  await db.$disconnect();
  console.log(`Admin ${email} is ready.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
