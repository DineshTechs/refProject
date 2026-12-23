import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { headers } from "next/headers";
import { siteUrl } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import { GoogleTagManagerHead, GoogleTagManagerNoscript } from "@/components/site/gtm";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

// Read at run time (not inlined at build time), so one build works for any domain.
export async function generateMetadata(): Promise<Metadata> {
  // The Favicon URL from Website Settings, or the built-in icon (also when the database is away).
  const icon = await getSettings("site").then((s) => s.faviconUrl, () => "");
  return { metadataBase: new URL(siteUrl()), icons: { icon: icon || "/favicon.ico" } };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

/** Tag Manager container for public pages; none in admin (the proxy marks admin requests). */
async function tagManager(): Promise<{ id: string; requireConsent: boolean } | null> {
  if ((await headers()).get("x-admin-area") === "1") return null;
  try {
    const [site, compliance] = await Promise.all([getSettings("site"), getSettings("compliance")]);
    return site.gtmContainerId ? { id: site.gtmContainerId, requireConsent: compliance.analyticsRequiresConsent } : null;
  } catch {
    return null; // never break a page over analytics
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const gtm = await tagManager();
  return (
    <html lang="en-IN" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>{gtm ? <GoogleTagManagerHead id={gtm.id} requireConsent={gtm.requireConsent} /> : null}</head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {gtm ? <GoogleTagManagerNoscript id={gtm.id} /> : null}
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
