import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/lib/auth/session";
import { getProductView } from "@/lib/public/product";
import { getSiteConfig } from "@/lib/public/data";
import { ProductView } from "@/components/site/product-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export const metadata = { title: "Preview", robots: { index: false, follow: false } };

export default async function ProductPreviewPage({ params }: PageProps<"/admin/products/[id]/preview">) {
  await requirePermissionPage("products");
  const { id } = await params;
  const v = await getProductView({ id });
  if (!v) notFound();
  const { baseUrl } = await getSiteConfig();
  return (
    <div className="-m-4 md:-m-6">
      <Alert className="rounded-none border-x-0 border-t-0">
        <AlertTitle>Preview · {v.product.status.toLowerCase()}</AlertTitle>
        <AlertDescription>
          This is how the product page will look. Amazon data older than the cache limit and prices without a fresh timestamp are hidden, exactly as on the live site.{" "}
          <Link href={`/admin/products/${id}`} className="underline">
            Back to editor
          </Link>
        </AlertDescription>
      </Alert>
      <div className="bg-background">
        <ProductView v={v} baseUrl={baseUrl} preview />
      </div>
    </div>
  );
}
