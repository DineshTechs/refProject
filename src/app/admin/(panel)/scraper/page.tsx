import { db } from "@/lib/db";
import { requirePermissionPage } from "@/lib/auth/session";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ScraperForm } from "./scraper-form";

export const metadata = { title: "Amazon Scraper" };

export default async function ScraperPage() {
  await requirePermissionPage("products");
  const categories = await db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader
        title="Amazon Scraper"
        description="Read a product's details straight from its Amazon India page, without the Amazon API. Review them, then import the product."
      />
      <Alert className="mb-4">
        <AlertTitle>Details only, no prices</AlertTitle>
        <AlertDescription>
          Title, brand, key features, description, images and specifications are read from the page. Prices are not, because Amazon only allows
          showing prices from its official API; the site keeps showing the Check Price button. Scraped specs are saved as unverified, so check them
          before publishing.
        </AlertDescription>
      </Alert>
      <ScraperForm categories={categories} />
    </>
  );
}
