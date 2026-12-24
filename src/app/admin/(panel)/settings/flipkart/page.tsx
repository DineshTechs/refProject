import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { LinkRouteCard } from "@/components/admin/link-route-card";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionPage } from "@/lib/auth/session";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { runFlipkartRefreshNow, testFlipkartConnection } from "../test-actions";

export const metadata = { title: "Flipkart Settings" };

export default async function FlipkartSettingsPage() {
  await requirePermissionPage("settings");
  const [flipkart, token, links, priced, routes] = await Promise.all([
    getSettings("flipkart"),
    secretStatus("flipkart", "apiToken"),
    db.affiliateLink.count({ where: { marketplace: FLIPKART_MARKETPLACE } }),
    db.affiliateLink.count({ where: { marketplace: FLIPKART_MARKETPLACE, priceDisplay: { not: null } } }),
    getLinkRoutes(),
  ]);

  return (
    <>
      <PageHeader
        title="Flipkart Settings"
        description="Flipkart Affiliate Program. Get your affiliate ID and API token at affiliate.flipkart.com → Tools → API Token."
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <SettingsForm
          group="flipkart"
          title="Affiliate account"
          initial={flipkart}
          fields={[
            { type: "switch", name: "enabled", label: "Use the Flipkart Affiliate API for prices" },
            { type: "text", name: "affiliateId", label: "Affiliate tracking ID (affid)", placeholder: "yourname", hint: "Added to Flipkart links that don't already carry an affid." },
            { type: "list", name: "additionalAffiliateIds", label: "Additional affiliate IDs", hint: "Optional, one per line. Used to recognise your own links. Manage all IDs in Affiliate IDs." },
            { type: "secret", name: "apiToken", label: "Affiliate API token", status: token },
            { type: "switch", name: "showPrices", label: "Show Flipkart prices and the price comparison (with timestamp)" },
            { type: "number", name: "priceCacheHours", label: "Show a Flipkart price for up to (hours)", min: 1, max: 24, hint: "Older prices are hidden and the button just says Check Price." },
          ]}
        />
        <div className="space-y-4">
          <LinkRouteCard stores={["flipkart"]} routes={routes} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connection test</CardTitle>
              <CardDescription>Looks up a product by its Flipkart product id (the pid in a Flipkart link).</CardDescription>
            </CardHeader>
            <CardContent>
              <TestButton label="Test connection" run={testFlipkartConnection} withInput={{ placeholder: "Flipkart pid, e.g. MOBGHWFHUYWGB5F2" }} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Flipkart links</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>Products with a Flipkart link: {links}</div>
              <div>With a fetched price: {priced}</div>
              <div className="pt-2">
                <TestButton
                  label="Refresh Flipkart prices now"
                  run={async () => {
                    "use server";
                    const r = await runFlipkartRefreshNow();
                    return { ok: r.errors.length === 0, message: `Checked ${r.checked}, refreshed ${r.refreshed}${r.errors.length ? `. Errors: ${r.errors.slice(0, 2).join("; ")}` : ""}` };
                  }}
                />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">How prices are shown</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• Flipkart prices come only from the Flipkart Affiliate API, never from scraping, and show with the time they were fetched.</p>
              <p>• Amazon prices appear only when the Amazon Creators API is connected and the price is under an hour old. Until then the comparison shows a Check Price button for Amazon.</p>
              <p>• &ldquo;Lower price&rdquo; is only marked when both stores have a fresh price.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
