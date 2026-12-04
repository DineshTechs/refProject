import type { NextRequest } from "next/server";
import { suggest } from "@/lib/public/search";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";
import { visitorHash } from "@/lib/analytics/track";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  if (q.trim().length < 2) return Response.json({ items: [] });
  const vh = visitorHash(await requestInfo());
  const rl = await rateLimit(`suggest:${vh ?? "anon"}`, 120, 60);
  if (!rl.ok) return Response.json({ items: [] }, { status: 429 });
  const items = await suggest(q);
  return Response.json({ items }, { headers: { "cache-control": "public, max-age=60", "x-robots-tag": "noindex" } });
}
