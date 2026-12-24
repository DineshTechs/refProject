import { getLinkRoutes } from "@/lib/affiliate/routes";
import { getSettings } from "@/lib/settings";
import { LinkRouteCard } from "@/components/admin/link-route-card";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Cuelinks Settings" };

export default async function CuelinksSettingsPage() {
  await requirePermissionPage("settings");
  const [{ myntraParams, ...cuelinks }, routes] = await Promise.all([getSettings("cuelinks"), getLinkRoutes()]);
  void myntraParams; // Moved to Myntra Settings.

  return (
    <>
      <PageHeader title="Cuelinks Settings" description="Earn through Cuelinks on stores where you have no affiliate ID of your own yet. Amazon links never go through Cuelinks." />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <SettingsForm
          key={cuelinks.publisherId}
          group="cuelinks"
          title="Cuelinks"
          initial={cuelinks}
          fields={[
            { type: "switch", name: "enabled", label: "Use Cuelinks", hint: "Turn off to stop sending any clicks through Cuelinks. Your ID and choices below are kept." },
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
            { type: "switch", name: "myntra", label: "Send Myntra links through Cuelinks", hint: "Turn off when Myntra gives you your own partner links (see Myntra Settings)." },
            {
              type: "select",
              name: "subId",
              label: "Name shown with each sale (sub ID)",
              hint: "Cuelinks shows it in its transaction report, so you can see what sold.",
              options: [
                { value: "product", label: "Product page" },
                { value: "button", label: "Product page and which button was pressed" },
                { value: "none", label: "Nothing" },
              ],
            },
          ]}
        />
        <div className="space-y-4">
          <LinkRouteCard stores={["flipkart", "myntra"]} routes={routes} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Good to know</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• In Cuelinks, this website must be an approved channel, and the Flipkart and Myntra campaigns must be open to you.</p>
              <p>• Sales show in Cuelinks under Reports, Transactions.</p>
              <p>• On phones, Cuelinks links can open in the browser instead of the store&apos;s app, because the visitor has to pass through Cuelinks first.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
