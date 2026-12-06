import "server-only";
import type { Metadata } from "next";
import { getSiteConfig } from "@/lib/public/data";

/**
 * Builds page metadata: title template, canonical URL (absolute, without
 * query parameters unless given), Open Graph and Twitter cards, robots.
 */
export async function buildMetadata(opts: {
  title: string;
  description?: string | null;
  path: string;
  image?: string | null;
  noindex?: boolean;
  type?: "website" | "article";
  absoluteTitle?: boolean;
  ogTitle?: string | null;
  ogDescription?: string | null;
  canonical?: string | null;
  publishedTime?: Date | null;
  modifiedTime?: Date | null;
}): Promise<Metadata> {
  const { site, seo, baseUrl } = await getSiteConfig();
  const fullTitle = opts.absoluteTitle ? opts.title : seo.titleTemplate.replace("%s", opts.title).replace("{site}", site.name);
  const description = opts.description || seo.defaultMetaDescription || site.tagline || undefined;
  const canonical = opts.canonical || `${baseUrl}${opts.path}`;
  // Falls back to the generated share image, so every page has a large preview.
  const image = opts.image || seo.defaultOgImage || `${baseUrl}/og-image.png`;
  const noindex = opts.noindex || seo.noindexSite;
  return {
    title: { absolute: fullTitle },
    description,
    alternates: { canonical },
    robots: noindex ? { index: false, follow: true } : { index: true, follow: true, "max-image-preview": "large" },
    openGraph: {
      type: opts.type ?? "website",
      url: canonical,
      siteName: site.name,
      title: opts.ogTitle || opts.title,
      description: opts.ogDescription || description,
      locale: "en_IN",
      ...(image ? { images: [{ url: image }] } : {}),
      ...(opts.type === "article" && opts.publishedTime ? { publishedTime: opts.publishedTime.toISOString() } : {}),
      ...(opts.type === "article" && opts.modifiedTime ? { modifiedTime: opts.modifiedTime.toISOString() } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: opts.ogTitle || opts.title,
      description: opts.ogDescription || description,
      ...(seo.twitterHandle ? { site: seo.twitterHandle.startsWith("@") ? seo.twitterHandle : `@${seo.twitterHandle}` } : {}),
      ...(image ? { images: [image] } : {}),
    },
  };
}
