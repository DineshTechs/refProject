import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { aiConfigured } from "@/lib/ai/client";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermissionPage } from "@/lib/auth/session";
import { autoGuideStatus } from "@/lib/guides/auto";
import { getSettings } from "@/lib/settings";
import { AutoGuides } from "./auto-guides";

export const metadata = { title: "Auto-create guides" };

export default async function AutoGuidesPage() {
  const admin = await requirePermissionPage("guides");
  const [status, aiReady, canSearch, amazon] = await Promise.all([autoGuideStatus(), aiConfigured(), webResearchAvailable(), getSettings("amazon")]);
  const mayImport = hasPermission(admin, "products");
  const missing = [
    ...(aiReady ? [] : [{ href: "/admin/settings/ai", label: "Add an AI key", why: "guides are written by AI, so nothing can be made without it." }]),
    ...(aiReady && !canSearch
      ? [{ href: "/admin/settings/ai", label: "Optional: add a Claude or OpenAI key", why: "for web search. Your current AI key (such as Gemini) suggests topics, picks products and writes the guides, but Google's terms do not allow using Gemini's web search to collect topics and ASINs. Without web search, you paste the Amazon or Flipkart page when the store blocks the server." }]
      : []),
    ...(amazon.partnerTag ? [] : [{ href: "/admin/settings/amazon", label: "Set your Amazon tracking ID", why: "without it Amazon products get no affiliate link." }]),
  ];
  return (
    <>
      <PageHeader
        title="Auto-create guides"
        description="Finds what people look for now, such as “best gaming phone under ₹20,000”, imports fitting products and writes the complete guide with your affiliate links and SEO."
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/guides">All guides</Link>
          </Button>
        }
      />
      {missing.length ? (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTitle>{aiReady && amazon.partnerTag ? "Good to know" : "Set up first"}</AlertTitle>
          <AlertDescription>
            <ul>
              {missing.map((m) => (
                <li key={m.label}>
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
      {mayImport ? (
        <AutoGuides initial={status} aiReady={aiReady} canSearch={canSearch} />
      ) : (
        <p className="text-sm text-muted-foreground">This page also imports products, so you need the Products permission. Ask the site owner.</p>
      )}
    </>
  );
}
