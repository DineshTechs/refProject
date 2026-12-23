import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requestInfo, deviceTypeFromUA } from "@/lib/request";
import { classifyPath, isBot, referrerHost, trafficSource, visitorHash } from "@/lib/analytics/track";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({ path: z.string().max(300).startsWith("/"), referrer: z.string().max(500).nullable().optional() });

/** First-party, cookieless page-view beacon. */
export async function POST(req: NextRequest) {
  const info = await requestInfo();
  // Bots and the site's own team are not the audience.
  if (isBot(info.userAgent) || req.cookies.has(SESSION_COOKIE)) return new Response(null, { status: 204 });
  let body: unknown;
  try {
    body = JSON.parse((await req.text()).slice(0, 2000));
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });
  const path = parsed.data.path.split("?")[0];
  if (path.startsWith("/admin") || path.startsWith("/api")) return new Response(null, { status: 204 });

  const vh = visitorHash(info);
  after(async () => {
    try {
      if (vh) {
        const rl = await rateLimit(`pv:${vh}`, 120, 60);
        if (!rl.ok) return;
      }
      const { pageType, slug } = classifyPath(path);
      let entityId: string | null = null;
      if (slug) {
        if (pageType === "product") entityId = (await db.product.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;
        else if (pageType === "category") entityId = (await db.category.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;
        else if (pageType === "guide" || pageType === "gift") entityId = (await db.buyingGuide.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;
        else if (pageType === "comparison") {
          const c = await db.comparison.findUnique({ where: { slug }, select: { id: true } });
          if (c) {
            entityId = c.id;
            await db.comparison.update({ where: { id: c.id }, data: { viewCount: { increment: 1 } } });
          }
        }
      }
      const host = referrerHost(parsed.data.referrer, req.nextUrl.hostname);
      await db.pageView.create({
        data: {
          path,
          pageType,
          entityId,
          referrerHost: host,
          source: trafficSource(host),
          deviceType: deviceTypeFromUA(info.userAgent),
          country: info.country,
          visitorHash: vh,
        },
      });
    } catch (e) {
      console.error("page view log failed", e);
    }
  });
  return new Response(null, { status: 204 });
}
