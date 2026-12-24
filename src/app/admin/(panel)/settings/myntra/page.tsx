import Link from "next/link";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { getSettings } from "@/lib/settings";
import { LinkRouteCard } from "@/components/admin/link-route-card";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionPage } from "@/lib/auth/session";
import { testMyntraPage } from "../test-actions";

export const metadata = { title: "Myntra Settings" };

export default async function MyntraSettingsPage() {
  await requirePermissionPage("settings");
  const [myntra, { myntraStatement }, routes] = await Promise.all([getSettings("myntra"), getSettings("compliance"), getLinkRoutes()]);

  return (
    <>
      <PageHeader title="Myntra Settings" description="How Myntra buttons show on your site and how they earn. Myntra has no price API, so its buttons say Check Price." />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <SettingsForm
            group="myntra"
            title="Myntra buttons"
            initial={myntra}
            fields={[
              {
                type: "select",
                name: "showButtons",
                label: "Show Myntra buttons on the site",
                hint: "The links stay saved. A product sold only on Myntra has no store button while its button is hidden.",
                options: [
                  { value: "always", label: "Always" },
                  { value: "earning", label: "Only when the links earn (Cuelinks or your own)" },
                  { value: "never", label: "Never" },
                ],
              },
              {
                type: "text",
                name: "linkParams",
                label: "Your own Myntra link parameters",
                placeholder: "name=value",
                hint: "Leave empty while you use Cuelinks. If Myntra gives you your own partner links, put the part after the ? here and turn Myntra off in Cuelinks Settings.",
              },
            ]}
          />
          <SettingsForm
            group="compliance"
            title="Myntra affiliate statement"
            description="Shown to visitors on pages with a Myntra button."
            initial={{ myntraStatement }}
            fields={[{ type: "textarea", name: "myntraStatement", label: "Statement", rows: 2 }]}
          />
        </div>
        <div className="space-y-4">
          <LinkRouteCard stores={["myntra"]} routes={routes} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Can your site read Myntra?</CardTitle>
              <CardDescription>Myntra often refuses servers. This tries one product page and saves nothing.</CardDescription>
            </CardHeader>
            <CardContent>
              <TestButton label="Test" run={testMyntraPage} withInput={{ placeholder: "Myntra product link" }} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Finding Myntra products</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>
                Choose Myntra as a store in the{" "}
                <Link className="underline" href="/admin/ai-scraper">
                  AI Bulk Scraper
                </Link>
                ,{" "}
                <Link className="underline" href="/admin/autopilot">
                  Autopilot
                </Link>{" "}
                or{" "}
                <Link className="underline" href="/admin/guides/auto">
                  Auto-create guides
                </Link>
                . Single links go in{" "}
                <Link className="underline" href="/admin/import">
                  Import Product
                </Link>
                .
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
