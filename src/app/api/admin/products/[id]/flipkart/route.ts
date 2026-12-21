import { adminRoute, apiError, json } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { FlipkartApiError, refreshFlipkartLink } from "@/lib/flipkart/api";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/admin/products/:id/flipkart — fetch the latest Flipkart price for the product's saved Flipkart link. */
export const POST = adminRoute<Ctx>(async (_req, { params }, admin) => {
  const { id } = await params;
  const link = await db.affiliateLink.findFirst({
    where: { productId: id, marketplace: FLIPKART_MARKETPLACE },
    select: { id: true, externalId: true },
  });
  if (!link) return apiError("Save a Flipkart link for this product first.", 404);
  try {
    const o = await refreshFlipkartLink(link);
    await audit({ adminId: admin.id, action: "product.refresh_flipkart", entityType: "Product", entityId: id });
    return json({
      message: o.priceDisplay
        ? `Flipkart price: ${o.priceDisplay}${o.inStock === false ? " (out of stock)" : ""}.`
        : "Flipkart returned the product without a price.",
    });
  } catch (e) {
    if (e instanceof FlipkartApiError) return apiError(e.message, e.kind === "NOT_CONFIGURED" ? 412 : e.kind === "NOT_FOUND" ? 404 : 502);
    throw e;
  }
}, "products");
