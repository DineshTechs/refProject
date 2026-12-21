import { db } from "@/lib/db";
import { getSettings, providerChain, providerKeyStatus } from "@/lib/settings";
import { ProvidersEditor } from "./providers-editor";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { daysAgo, formatNumber } from "@/lib/format";
import { testAI } from "../test-actions";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "AI Settings" };

export default async function AISettingsPage() {
  await requirePermissionPage("settings");
  const since = daysAgo(30);
  const [ai, jobs, tokens] = await Promise.all([
    getSettings("ai"),
    db.aIContentJob.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    db.aIContentJob.aggregate({ where: { createdAt: { gte: since } }, _sum: { promptTokens: true, completionTokens: true } }),
  ]);
  const providers = await Promise.all(providerChain(ai).map(async (p) => ({ ...p, keyStatus: await providerKeyStatus(p) })));
  return (
    <>
      <PageHeader title="AI Settings" description="Provider and writing settings for product pages, SEO metadata, FAQs and buying guides." />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
        <ProvidersEditor initial={providers} />
        <SettingsForm
          group="ai"
          title="Generation"
          initial={ai}
          fields={[
            { type: "number", name: "temperature", label: "Temperature", min: 0, max: 2, step: 0.1, hint: "Used by OpenAI-style models that accept it; ignored otherwise." },
            { type: "number", name: "maxOutputTokens", label: "Maximum output tokens", min: 500, max: 32000, step: 100 },
            {
              type: "select",
              name: "language",
              label: "Default content language",
              options: [
                { value: "en", label: "English" },
                { value: "hi", label: "Hindi" },
              ],
            },
            {
              type: "select",
              name: "contentLength",
              label: "Content length",
              options: [
                { value: "short", label: "Short (250–350 words)" },
                { value: "standard", label: "Standard (450–650 words)" },
                { value: "long", label: "Long (800–1100 words)" },
              ],
            },
            { type: "textarea", name: "writingStyle", label: "Writing style", rows: 3 },
            { type: "switch", name: "autoGenerateOnImport", label: "Generate content automatically on import" },
          ]}
        />
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connection test</CardTitle>
              <CardDescription>Save providers first. Each enabled provider is tested on its own.</CardDescription>
            </CardHeader>
            <CardContent>
              <TestButton label="Test all providers" run={testAI} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Usage (30 days)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {jobs.length === 0 ? <p className="text-muted-foreground">No AI jobs yet.</p> : null}
              {jobs.map((j) => (
                <div key={j.status}>
                  {j.status.toLowerCase()}: {j._count._all}
                </div>
              ))}
              <div className="pt-2">Prompt tokens: {formatNumber(tokens._sum.promptTokens ?? 0)}</div>
              <div>Output tokens: {formatNumber(tokens._sum.completionTokens ?? 0)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Content safeguards</CardTitle>
              <CardDescription>Applied to every generation.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• Only verified facts (Amazon API data or your verified entries) are given to the model.</p>
              <p>• Sentences with numbers/specs not found in those facts are removed.</p>
              <p>• Claims of hands-on testing, ratings, reviews, urgency and prices are removed.</p>
              <p>• Copying of Amazon feature text and near-duplicates across pages are flagged.</p>
              <p>• Internal links are kept only when they point to real pages on this site.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
