import Link from "next/link";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { aiConfigured } from "@/lib/ai/client";
import { getCreatorsConfig, missingConfig } from "@/lib/amazon/creators-api";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ImportForm } from "./import-form";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Import Product" };

export default async function ImportPage({ searchParams }: PageProps<"/admin/import">) {
  const sp = await searchParams;
  const admin = await requirePermissionPage("products");
  const [cfg, aiReady, publishing, categories, recent] = await Promise.all([
    getCreatorsConfig(),
    aiConfigured(),
    getSettings("publishing"),
    db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.importJob.findMany({
      where: admin.permissions.includes("imports.all") ? {} : { createdById: admin.id },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, input: true, asin: true, status: true, createdAt: true, product: { select: { id: true, title: true } } },
    }),
  ]);
  const apiMissing = missingConfig(cfg);

  return (
    <>
      <PageHeader
        title="Import Product"
        description="Paste an Amazon India link (product URL, affiliate link, amzn.to or ASIN) a Flipkart product link or a Myntra product link. The store is detected from the link."
        actions={
          <Link href="/admin/import/bulk" className="text-sm text-primary underline">
            Import many products at once
          </Link>
        }
      />
      <div className="mb-4 grid gap-3 md:grid-cols-2">
        {apiMissing.length ? (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTitle>Amazon Creators API not connected</AlertTitle>
            <AlertDescription>
              Imports will create draft products with the ASIN and your affiliate link; you can fill in details manually. Missing: {apiMissing.join(", ")}.{" "}
              <Link href="/admin/settings/amazon" className="underline">
                Configure
              </Link>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert>
            <AlertTitle>Amazon Creators API connected</AlertTitle>
            <AlertDescription>Verified product data will be fetched for {cfg.marketplace.name}.</AlertDescription>
          </Alert>
        )}
        {!aiReady ? (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTitle>AI content generation not configured</AlertTitle>
            <AlertDescription>
              Products will be imported without editorial content.{" "}
              <Link href="/admin/settings/ai" className="underline">
                Add an API key
              </Link>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert>
            <AlertTitle>AI content generation ready</AlertTitle>
            <AlertDescription>Unique content is generated from verified facts only.</AlertDescription>
          </Alert>
        )}
      </div>
      <ImportForm
        categories={categories}
        defaultMode={publishing.defaultImportMode}
        openManual={sp.manual === "1"}
        recent={recent.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
      />
    </>
  );
}
