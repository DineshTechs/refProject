import { sitemapEntries, urlsetXml } from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

/** GET /sitemaps/<pages|categories|guides|comparisons|products-N>.xml */
export async function GET(_req: Request, ctx: RouteContext<"/sitemaps/[file]">) {
  const { file } = await ctx.params;
  const entries = await sitemapEntries(file);
  if (!entries) return new Response("Not found", { status: 404 });
  return new Response(urlsetXml(entries), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
