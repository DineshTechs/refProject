import { indexXml, sitemapIndex } from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

/** GET /sitemap.xml — sitemap index pointing to typed child sitemaps. */
export async function GET() {
  const xml = indexXml(await sitemapIndex());
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
