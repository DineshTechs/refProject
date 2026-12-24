import Link from "next/link";
import { CheckCircle2, CircleAlert, ExternalLink } from "lucide-react";
import { cuelinksUrl, storeUsesCuelinks, type LinkRoutes } from "@/lib/affiliate/route";
import { db } from "@/lib/db";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const STORES = {
  flipkart: { label: "Flipkart", marketplace: FLIPKART_MARKETPLACE, home: "https://www.flipkart.com/", own: (r: LinkRoutes) => r.flipkartId && `Direct, with your affiliate ID ${r.flipkartId}` },
  myntra: { label: "Myntra", marketplace: MYNTRA_MARKETPLACE, home: "https://www.myntra.com/", own: (r: LinkRoutes) => r.myntraParams && "Direct, with your own link parameters" },
};

/** Where clicks on these stores' buttons go with the settings as saved. */
export async function LinkRouteCard({ stores, routes }: { stores: (keyof typeof STORES)[]; routes: LinkRoutes }) {
  const rows = await Promise.all(stores.map(async (key) => ({ ...STORES[key], links: await db.affiliateLink.count({ where: { marketplace: STORES[key].marketplace } }) })));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Where clicks go now</CardTitle>
        <CardDescription>Links on the site follow the settings as soon as you save.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {rows.map((s) => {
          const via = storeUsesCuelinks(s.marketplace, routes);
          const own = s.own(routes);
          return (
            <div key={s.label} className="flex gap-2">
              {via || own ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />}
              <div>
                <div className="font-medium">
                  {s.label} <span className="font-normal text-muted-foreground">({s.links} product{s.links === 1 ? "" : "s"})</span>
                </div>
                <div className="text-muted-foreground">{via ? `Through Cuelinks channel ${routes.cuelinksId}` : own || "Direct, without any ID: sales are not credited to you"}</div>
                {via ? (
                  <a className="inline-flex items-center gap-1 underline underline-offset-2" href={cuelinksUrl(routes.cuelinksId, s.home, "test")} target="_blank" rel="noopener">
                    Try a Cuelinks link <ExternalLink className="size-3" aria-hidden />
                  </a>
                ) : null}
              </div>
            </div>
          );
        })}
        <p className="text-muted-foreground">
          Clicks per store are on the{" "}
          <Link className="underline" href="/admin/affiliate-ids">
            Affiliate IDs
          </Link>{" "}
          page.
        </p>
      </CardContent>
    </Card>
  );
}
