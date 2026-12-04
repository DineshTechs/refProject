import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import { testAI } from "../test-actions";

export const metadata = { title: "AI Settings" };

export default async function AISettingsPage() {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [ai, key, jobs, tokens] = await Promise.all([
    getSettings("ai"),
    secretStatus("ai", "apiKey"),
    db.aIContentJob.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    db.aIContentJob.aggregate({ where: { createdAt: { gte: since } }, _sum: { promptTokens: true, completionTokens: true } }),
  ]);
  return (
    <>
      <PageHeader title="AI Settings" description="Provider and writing settings for product pages, SEO metadata, FAQs and buying guides." />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <SettingsForm
          group="ai"
          title="Provider & generation"
          initial={ai}
          fields={[
            {
              type: "select",
              name: "provider",
              label: "AI provider",
              options: [
                { value: "openai", label: "OpenAI" },
                { value: "openai-compatible", label: "OpenAI-compatible API (custom base URL)" },
              ],
            },
            { type: "url", name: "baseUrl", label: "Base URL (OpenAI-compatible only)", placeholder: "https://api.example.com/v1" },
            { type: "secret", name: "apiKey", label: "API key", status: key },
            { type: "text", name: "model", label: "Model", hint: "Any chat model your provider offers that supports JSON output." },
            { type: "number", name: "temperature", label: "Temperature", min: 0, max: 2, step: 0.1, hint: "Ignored by models that only support the default." },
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
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connection test</CardTitle>
            </CardHeader>
            <CardContent>
              <TestButton label="Test AI provider" run={testAI} />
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
