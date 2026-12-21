import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { apiUsage } from "@/lib/amazon/creators-api";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { runAmazonRefreshNow, testAmazonConnection } from "../test-actions";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Amazon API Settings" };

export default async function AmazonSettingsPage() {
  await requirePermissionPage("settings");
  const [amazon, secret, usage, logs, stale] = await Promise.all([
    getSettings("amazon"),
    secretStatus("amazon", "credentialSecret"),
    apiUsage(),
    db.aPIRequestLog.findMany({ where: { provider: "AMAZON_CREATORS" }, orderBy: { createdAt: "desc" }, take: 15 }),
    db.product.count({ where: { status: "PUBLISHED", dataSource: "CREATORS_API", apiRefreshAfter: { lte: new Date() } } }),
  ]);

  return (
    <>
      <PageHeader
        title="Amazon API Settings"
        description="Amazon Creators API (the successor to PA-API 5.0). Create credentials in Associates Central → Tools → Creators API."
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <SettingsForm
            group="amazon"
            title="Credentials & marketplace"
            initial={amazon}
            fields={[
              { type: "switch", name: "enabled", label: "Use the Creators API for imports and refreshes" },
              { type: "select", name: "marketplace", label: "Marketplace", options: [{ value: "IN", label: "Amazon India (www.amazon.in)" }] },
              { type: "text", name: "partnerTag", label: "Associate tracking ID (partner tag)", placeholder: "yourtag-21" },
              { type: "list", name: "additionalPartnerTags", label: "Additional tracking IDs", hint: "Optional, one per line. Used to recognise your own tagged links." },
              { type: "text", name: "credentialId", label: "Credential ID (client ID)" },
              { type: "secret", name: "credentialSecret", label: "Credential Secret", status: secret },
              {
                type: "select",
                name: "credentialVersion",
                label: "Credential version",
                hint: "India credentials use version 3.2 (EU token endpoint).",
                options: [
                  { value: "3.2", label: "3.2 (EU incl. India)" },
                  { value: "3.1", label: "3.1 (North America)" },
                  { value: "3.3", label: "3.3 (Far East)" },
                ],
              },
              { type: "number", name: "maxRequestsPerSecond", label: "Max requests per second", min: 0.1, max: 10, step: 0.1, hint: "New accounts start at 1 TPS / 8,640 per day." },
              { type: "switch", name: "showPrices", label: "Show prices and availability (with timestamp)" },
              { type: "number", name: "offerCacheMinutes", label: "Price/availability cache (minutes)", min: 5, max: 60, hint: "Amazon recommends refreshing offers at least hourly." },
              { type: "number", name: "itemCacheHours", label: "Product info & image link cache (hours)", min: 1, max: 24, hint: "Max 24 h; stale Amazon data is hidden until refreshed." },
            ]}
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent API requests</CardTitle>
              <CardDescription>Secrets are never logged.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Operation</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">ms</TableHead>
                    <TableHead>Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-muted-foreground">
                        No requests yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    logs.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="whitespace-nowrap text-xs">{formatDateTime(l.createdAt)}</TableCell>
                        <TableCell>{l.operation}</TableCell>
                        <TableCell className={l.success ? "text-emerald-700" : "text-red-600"}>{l.statusCode ?? (l.success ? "ok" : "error")}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.durationMs}</TableCell>
                        <TableCell className="max-w-xs truncate text-xs" title={l.errorMessage ?? ""}>
                          {l.errorMessage}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connection test</CardTitle>
              <CardDescription>Gets an access token; add an ASIN to also test a product lookup.</CardDescription>
            </CardHeader>
            <CardContent>
              <TestButton label="Test connection" run={testAmazonConnection} withInput={{ placeholder: "Optional test ASIN" }} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Usage (last 24 hours)</CardTitle>
              <CardDescription>From this site&apos;s request log. Amazon sets your quota from recent sales.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>API calls: {usage.last24h}</div>
              <div>Errors: {usage.errors24h}</div>
              <div>Throttled (429): {usage.throttled24h}</div>
              <div>Last call: {usage.lastCall ? formatDateTime(usage.lastCall.createdAt) : "never"}</div>
              <div>Published products due for refresh: {stale}</div>
              <div className="pt-2">
                <TestButton
                  label="Refresh stale products now"
                  run={async () => {
                    "use server";
                    const r = await runAmazonRefreshNow();
                    return { ok: r.errors.length === 0, message: `Checked ${r.checked}, refreshed ${r.refreshed}${r.errors.length ? `. Errors: ${r.errors.slice(0, 2).join("; ")}` : ""}` };
                  }}
                />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Data rules applied</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• Product pages are never scraped; data comes only from the Creators API or your manual entry.</p>
              <p>• Prices and availability are shown only while fresh, with an IST timestamp and Amazon&apos;s disclaimer; otherwise they are hidden.</p>
              <p>• Amazon images are hotlinked, not stored, and refreshed within 24 hours.</p>
              <p>• Vended links and your tracking tags are used unchanged.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
