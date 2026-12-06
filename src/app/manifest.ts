import type { MetadataRoute } from "next";
import { getSiteConfig } from "@/lib/public/data";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { site } = await getSiteConfig();
  return {
    name: site.name,
    short_name: site.name.slice(0, 12),
    description: site.tagline,
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    lang: "en-IN",
    icons: [{ src: site.faviconUrl || "/favicon.ico", sizes: "any" }],
  };
}
