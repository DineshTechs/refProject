import "server-only";
import { createClient } from "./prisma-client";

type Client = ReturnType<typeof createClient>;

declare global {
  var __prisma: Client | undefined;
}

/** Shared Prisma client (one per server process; reused across HMR in dev). */
export const db: Client = globalThis.__prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = db;
}
