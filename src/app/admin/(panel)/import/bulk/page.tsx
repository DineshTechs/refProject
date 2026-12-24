import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { requirePermissionPage } from "@/lib/auth/session";
import { getCreatorsConfig, missingConfig } from "@/lib/amazon/creators-api";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BulkImport } from "./bulk-import";

export const metadata = { title: "Bulk Import" };

export default async function BulkImportPage() {
  await requirePermissionPage("products");
  const [cfg, publishing] = await Promise.all([getCreatorsConfig(), getSettings("publishing")]);
  const apiMissing = missingConfig(cfg);
  return (
    <>
      <PageHeader
        title="Bulk Import"
        description="Import up to 100 Amazon India, Flipkart or Myntra products at once: paste links or ASINs, or upload a CSV or text file."
        actions={
          <Link href="/admin/import" className="text-sm text-primary underline">
            Import a single product
          </Link>
        }
      />
      {apiMissing.length ? (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTitle>Amazon Creators API not connected</AlertTitle>
          <AlertDescription>
            Each product is saved as a draft with only its ASIN and your affiliate link, without images or details.{" "}
            <Link href="/admin/settings/amazon" className="underline">
              Connect the API
            </Link>{" "}
            first to import full product data.
          </AlertDescription>
        </Alert>
      ) : null}
      <BulkImport defaultMode={publishing.defaultImportMode} />
    </>
  );
}
