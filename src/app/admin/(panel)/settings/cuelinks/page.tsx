import Link from "next/link";
import { CheckCircle2, CircleAlert, ExternalLink } from "lucide-react";
import { cuelinksUrl } from "@/lib/affiliate/route";
import { db } from "@/lib/db";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Cuelinks & Myntra" };

export default async function CuelinksSettingsPage() {
  await requirePermissionPage("settings");
  const [cuelinks, flipkart, flipkartLinks, myntraLinks] = await Promise.all([
    getSettings("cuelinks"),
    getSettings("flipkart"),
    db.affiliateLink.count({ where: { marketplace: FLIPKART_MARKETPLACE } }),
    db.affiliateLink.count({ where: { marketplace: MYNTRA_MARKETPLACE } }),
  ]);
  const id = cuelinks.publisherId;
  const stores = [
    {
      name: "Flipkart",
      links: flipkartLinks,
      via: id && cuelinks.flipkart,
      own: flipkart.affiliateId ? `Direct, with your affiliate ID ${flipkart.affiliateId}` : null,
      home: "https://www.flipkart.com/",
    },
    { name: "Myntra", links: myntraLinks, via: id && cuelinks.myntra, own: cuelinks.myntraParams ? "Direct, with your own parameters" : null, home: "https://www.myntra.com/" },
  ];

  return (
    <>
      <PageHeader
        title="Cuelinks & Myntra"
        description="Earn on Flipkart and Myntra through Cuelinks until you have your own affiliate IDs. Amazon links never go through Cuelinks."
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <SettingsForm
          key={id}
          group="cuelinks"
          title="Cuelinks"
          initial={cuelinks}
          fields={[
            {
              type: "text",
              name: "publisherId",
              label: "Cuelinks channel ID",
              placeholder: "123456, or a linksredirect.com link",
              hint: "The number of your approved channel (this website) in Cuelinks. You can also paste a long linksredirect.com link made there, and the ID is read from it.",
              helpUrl: "https://www.cuelinks.com/",
              helpLabel: "Open Cuelinks",
            },
            { type: "switch", name: "flipkart", label: "Send Flipkart links through Cuelinks", hint: "Turn off when you have your own Flipkart affiliate ID. All Flipkart links then use it at once." },
            { type: "switch", name: "myntra", label: "Send Myntra links through Cuelinks" },
            {
              type: "text",
              name: "myntraParams",
              label: "Your own Myntra link parameters",
              placeholder: "name=value",
              hint: "Leave empty for now. If Myntra gives you your own partner links, put the part after the ? here and turn Myntra off above.",
            },
          ]}
        />
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Where clicks go now</CardTitle>
              <CardDescription>Links on the site follow these settings as soon as you save.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {stores.map((s) => {
                const earns = s.via || s.own;
                return (
                  <div key={s.name} className="flex gap-2">
                    {earns ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />}
                    <div>
                      <div className="font-medium">
                        {s.name} <span className="font-normal text-muted-foreground">({s.links} product{s.links === 1 ? "" : "s"})</span>
                      </div>
                      <div className="text-muted-foreground">{s.via ? `Through Cuelinks channel ${id}` : (s.own ?? "Direct, without any ID: sales are not credited to you")}</div>
                      {s.via ? (
                        <a className="inline-flex items-center gap-1 underline underline-offset-2" href={cuelinksUrl(id, s.home, "test")} target="_blank" rel="noopener">
                          Try a Cuelinks link <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Good to know</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• In Cuelinks, this website must be an approved channel, and the Flipkart and Myntra campaigns must be open to you.</p>
              <p>• Sales show in Cuelinks under Reports, Transactions. The sub ID there is the page name of the product that was clicked.</p>
              <p>• On phones, Cuelinks links can open in the browser instead of the store&apos;s app, because the visitor has to pass through Cuelinks first.</p>
              <p>
                • Clicks per store are on the{" "}
                <Link className="underline" href="/admin/affiliate-ids">
                  Affiliate IDs
                </Link>{" "}
                page.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
