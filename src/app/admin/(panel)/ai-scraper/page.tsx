import { storeUsesCuelinks } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { aiConfigured } from "@/lib/ai/client";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { getAudienceInterests } from "@/lib/audience/interests";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermissionPage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { AiScraper } from "./ai-scraper";

export const metadata = { title: "AI Bulk Scraper" };

export default async function AiScraperPage() {
  const admin = await requirePermissionPage("products");
  const routes = await getLinkRoutes();
  const [categories, aiReady, canResearch, amazon, flipkart, audience] = await Promise.all([
    db.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    aiConfigured(),
    webResearchAvailable(),
    getSettings("amazon"),
    getSettings("flipkart"),
    // Visitor activity is analytics data, so its tab needs that permission too.
    hasPermission(admin, "analytics") ? getAudienceInterests() : null,
  ]);
  const missing = [
    ...(aiReady ? [] : [{ href: "/admin/settings/ai", label: "Add an AI key", why: "without it no content is written, so products stay incomplete." }]),
    ...(amazon.partnerTag ? [] : [{ href: "/admin/settings/amazon", label: "Set your Amazon tracking ID", why: "without it Amazon products get no affiliate link." }]),
    ...(flipkart.affiliateId || storeUsesCuelinks(FLIPKART_MARKETPLACE, routes) ? [] : [{ href: "/admin/settings/flipkart", label: "Set your Flipkart affiliate ID or Cuelinks", why: "without it Flipkart sales earn you nothing." }]),
    ...(storeUsesCuelinks(MYNTRA_MARKETPLACE, routes) ? [] : [{ href: "/admin/settings/cuelinks", label: "Set your Cuelinks ID", why: "without it Myntra sales earn you nothing." }]),
  ];
  return (
    <>
      <PageHeader
        title="AI Bulk Scraper"
        description="Pick a category, keyword or trend, or let AI learn from your visitors, and how many products you want. The app finds them on Amazon India, Flipkart or Myntra, collects their details, writes the content and fixes the SEO."
      />
      {missing.length ? (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTitle>Set up first</AlertTitle>
          <AlertDescription>
            <ul>
              {missing.map((m) => (
                <li key={m.href}>
                  <Link href={m.href} className="underline">
                    {m.label}
                  </Link>
                  : {m.why}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <AiScraper
        categories={categories}
        aiReady={aiReady}
        canResearch={canResearch}
        audience={audience && { days: audience.days, needed: audience.needed, enough: audience.enough, actions: audience.actions, top: audience.signals.slice(0, 8).map((s) => s.detail) }}
      />
    </>
  );
}
