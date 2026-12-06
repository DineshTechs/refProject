import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Quick check for the hosting setup: shows whether the app is running and
 * whether it can reach the database. Reveals no settings or secrets.
 */
export async function GET() {
  const started = Date.now();
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out after 8 s")), 8000));
  try {
    await Promise.race([db.$runCommandRaw({ ping: 1 }), timeout]);
    return Response.json({ app: "ok", database: "ok", ms: Date.now() - started });
  } catch (e) {
    const first = (e as Error).message.split("\n").find((l) => l.trim()) ?? "unknown error";
    const message = first.replace(/mongodb(\+srv)?:\/\/\S+/gi, "[database url]");
    return Response.json(
      { app: "ok", database: "unreachable", hint: "Check the server .env DATABASE_URL and MongoDB Atlas Network Access (allow this server's IP).", error: message.slice(0, 200) },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
