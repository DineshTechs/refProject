import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { getSiteConfig } from "@/lib/public/data";

/**
 * One consistent identity for the site in structured data. Every page that
 * names the publisher points at the same Organization node (by @id), so search
 * and AI engines see one entity instead of many loose name strings.
 */

/** Trust pages that describe how the site works; listed when they are published. */
export const TRUST_PAGE_SLUGS = ["about", "how-we-research", "affiliate-disclosure", "privacy-policy", "contact"] as const;

export const organizationId = (baseUrl: string) => `${baseUrl}/#organization`;
export const websiteId = (baseUrl: string) => `${baseUrl}/#website`;

/** Slugs of the published, indexable trust pages (cached per request). */
export const publishedTrustPages = cache(async () => {
  const rows = await db.page.findMany({
    where: { slug: { in: [...TRUST_PAGE_SLUGS] }, status: "PUBLISHED", type: { not: "BLOG" } },
    select: { slug: true, title: true, excerpt: true },
  });
  return new Map(rows.map((r) => [r.slug, r]));
});

/** Short reference to the publisher, for author/publisher fields. */
export async function publisherRef() {
  const { site, baseUrl } = await getSiteConfig();
  return {
    "@type": "Organization",
    "@id": organizationId(baseUrl),
    name: site.organizationName || site.name,
    url: baseUrl,
    ...(site.logoUrl ? { logo: { "@type": "ImageObject", url: site.logoUrl } } : {}),
  };
}

/** Full Organization and WebSite nodes, emitted on the home page. */
export async function siteEntityGraph() {
  const [{ site, baseUrl }, trust] = await Promise.all([getSiteConfig(), publishedTrustPages()]);
  const sameAs = Object.values(site.social).filter(Boolean);
  const org = {
    "@type": "Organization",
    "@id": organizationId(baseUrl),
    name: site.organizationName || site.name,
    ...(site.organizationName && site.organizationName !== site.name ? { alternateName: site.name } : {}),
    url: baseUrl,
    ...(site.tagline ? { description: site.tagline } : {}),
    ...(site.logoUrl ? { logo: { "@type": "ImageObject", url: site.logoUrl } } : {}),
    ...(site.contactEmail ? { email: site.contactEmail } : {}),
    ...(trust.has("contact") || site.contactEmail
      ? {
          contactPoint: {
            "@type": "ContactPoint",
            contactType: "customer support",
            ...(site.contactEmail ? { email: site.contactEmail } : {}),
            url: `${baseUrl}/contact`,
            areaServed: "IN",
            availableLanguage: ["en", "hi"],
          },
        }
      : {}),
    ...(trust.has("how-we-research") ? { publishingPrinciples: `${baseUrl}/how-we-research` } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
  const website = {
    "@type": "WebSite",
    "@id": websiteId(baseUrl),
    name: site.name,
    url: baseUrl,
    inLanguage: "en-IN",
    publisher: { "@id": organizationId(baseUrl) },
    potentialAction: { "@type": "SearchAction", target: `${baseUrl}/search?q={search_term_string}`, "query-input": "required name=search_term_string" },
  };
  return { "@context": "https://schema.org", "@graph": [org, website] };
}
