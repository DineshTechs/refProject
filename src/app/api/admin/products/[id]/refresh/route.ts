import { adminRoute, apiError, json } from "@/lib/api";
import { db } from "@/lib/db";
import { CreatorsApiError, getItems } from "@/lib/amazon/creators-api";
import { mapCreatorsItem } from "@/lib/amazon/mapper";
import { applyApiData } from "@/lib/amazon/sync";
import { refreshCompleteness, runProductSeo } from "@/lib/products/service";
import { audit } from "@/lib/audit";
import { AMAZON_ONLY } from "@/lib/affiliate/marketplace";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/admin/products/:id/refresh — re-fetch verified data from the Creators API. */
export const POST = adminRoute<Ctx>(async (_req, { params }, admin) => {
  const { id } = await params;
  const p = await db.product.findUnique({ where: { id }, select: { id: true, asin: true, language: true, marketplace: true } });
  if (!p) return apiError("Product not found", 404);
  if (p.marketplace === MYNTRA_MARKETPLACE) return apiError("This product was imported from Myntra, which has no API to refresh it from.", 409);
  if (p.marketplace === FLIPKART_MARKETPLACE) return apiError("This product was imported from Flipkart. Use Fetch Flipkart price on the Affiliate links tab.", 409);
  try {
    const res = await getItems([p.asin], { language: p.language === "hi" ? "hi" : "en" });
    const item = res.items.find((i) => i.asin === p.asin);
    if (!item) {
      const msg = res.errors[0]?.message ?? "Amazon returned no data for this ASIN.";
      await db.affiliateLink.updateMany({ where: { productId: id, ...AMAZON_ONLY }, data: { status: "BROKEN", statusNote: msg, lastCheckedAt: new Date() } });
      return apiError(msg, 404);
    }
    await applyApiData(id, mapCreatorsItem(item), item);
    await refreshCompleteness(id);
    await runProductSeo(id);
    await audit({ adminId: admin.id, action: "product.refresh_api", entityType: "Product", entityId: id });
    return json({ message: "Product data refreshed from Amazon." });
  } catch (e) {
    if (e instanceof CreatorsApiError) return apiError(e.message, e.kind === "NOT_CONFIGURED" ? 412 : 502);
    throw e;
  }
}, "products");
