import type { MetadataRoute } from "next";
import { getSiteConfig } from "@/lib/public/data";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const { baseUrl, seo } = await getSiteConfig();
  if (seo.noindexSite) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Admin, APIs, outbound affiliate redirects and internal search results are not crawled.
      disallow: ["/admin", "/api/", "/go/", "/search"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
