import { db } from "@/lib/db";
import { requirePermissionPage } from "@/lib/auth/session";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ScraperForm } from "./scraper-form";

export const metadata = { title: "Product Scraper" };

export default async function ScraperPage() {
  await requirePermissionPage("products");
  const categories = await db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader
        title="Product Scraper"
        description="Read a product's details straight from its Amazon India, Flipkart or Myntra page. Review them, then import the product."
      />
      <Alert className="mb-4">
        <AlertTitle>Details only, no prices</AlertTitle>
        <AlertDescription>
          Title, brand, key features, description, images and specifications are read from the page. Prices are not, because store
          prices may only come from the official APIs; without one, the site shows the Check Price button. Scraped specs are saved as unverified, so check them
          before publishing.
        </AlertDescription>
      </Alert>
      <ScraperForm categories={categories} />
    </>
  );
}
