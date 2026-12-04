import "server-only";
import { db } from "@/lib/db";
import { getSiteConfig } from "@/lib/public/data";
import { formatDate } from "@/lib/format";

/** Fills {{tokens}} used in seeded legal pages with current site settings. */
export async function renderTokens(text: string, updatedAt: Date) {
  const { site, baseUrl } = await getSiteConfig();
  const map: Record<string, string> = {
    siteName: site.name,
    contactEmail: site.contactEmail || "the contact page",
    siteUrl: baseUrl,
    organizationName: site.organizationName || site.name,
    today: formatDate(updatedAt),
    lastUpdated: formatDate(updatedAt),
  };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => map[k] ?? m);
}

export async function getPublishedPage(slug: string, type?: "BLOG") {
  const p = await db.page.findFirst({
    where: { slug, status: "PUBLISHED", ...(type ? { type } : { type: { not: "BLOG" } }) },
    include: { seo: true },
  });
  if (!p) return null;
  return { ...p, title: await renderTokens(p.title, p.updatedAt), content: await renderTokens(p.content, p.updatedAt) };
}
