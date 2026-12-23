import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { aiConfigured } from "@/lib/ai/client";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { requirePermissionPage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { AiScraper } from "./ai-scraper";

export const metadata = { title: "AI Bulk Scraper" };

export default async function AiScraperPage() {
  await requirePermissionPage("products");
  const [categories, aiReady, canResearch, amazon, flipkart] = await Promise.all([
    db.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    aiConfigured(),
    webResearchAvailable(),
    getSettings("amazon"),
    getSettings("flipkart"),
  ]);
  const missing = [
    ...(aiReady ? [] : [{ href: "/admin/settings/ai", label: "Add an AI key", why: "without it no content is written, so products stay incomplete." }]),
    ...(amazon.partnerTag ? [] : [{ href: "/admin/settings/amazon", label: "Set your Amazon tracking ID", why: "without it Amazon products get no affiliate link." }]),
    ...(flipkart.affiliateId ? [] : [{ href: "/admin/settings/flipkart", label: "Set your Flipkart affiliate ID", why: "without it Flipkart sales earn you nothing." }]),
  ];
  return (
    <>
      <PageHeader
        title="AI Bulk Scraper"
        description="Pick a category, keyword or trend and how many products you want. The app finds them on Amazon India or Flipkart, collects their details, writes the content and fixes the SEO."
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
      <AiScraper categories={categories} aiReady={aiReady} canResearch={canResearch} />
    </>
  );
}
