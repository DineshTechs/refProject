import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { aiConfigured } from "@/lib/ai/client";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { getCreatorsConfig, missingConfig } from "@/lib/amazon/creators-api";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermissionPage } from "@/lib/auth/session";
import { autopilotStatus } from "@/lib/autopilot/run";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { Autopilot } from "./autopilot";

export const metadata = { title: "Autopilot" };

export default async function AutopilotPage() {
  const admin = await requirePermissionPage("products");
  const [settings, status, aiReady, canSearch, api, amazon, flipkart, me] = await Promise.all([
    getSettings("autopilot"),
    autopilotStatus(),
    aiConfigured(),
    webResearchAvailable(),
    getCreatorsConfig(),
    getSettings("amazon"),
    getSettings("flipkart"),
    db.admin.findUnique({ where: { id: admin.id }, select: { telegramId: true } }),
  ]);
  const { adminId, since, hold, ...form } = settings;
  void adminId;
  void since;
  void hold;
  const missing = [
    ...(aiReady ? [] : [{ href: "/admin/settings/ai", label: "Add an AI key", why: "Autopilot cannot choose products or write about them without it." }]),
    ...(amazon.partnerTag ? [] : [{ href: "/admin/settings/amazon", label: "Set your Amazon tracking ID", why: "without it Amazon products get no affiliate link." }]),
    ...(flipkart.affiliateId ? [] : [{ href: "/admin/settings/flipkart", label: "Set your Flipkart affiliate ID", why: "without it Flipkart sales earn you nothing." }]),
  ];
  return (
    <>
      <PageHeader title="Autopilot" description="Adds new products by itself on the schedule you choose: it finds them on Amazon India and Flipkart, picks the good ones, collects their details, writes the content and fixes the SEO." />
      {missing.length ? (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTitle>Set up first</AlertTitle>
          <AlertDescription>
            <ul>
              {missing.map((m) => (
                <li key={m.href}>
                  <Link href={m.href} className="underline">
                    {m.label}
                  </Link>
                  : {m.why}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <Autopilot
        initial={form}
        initialStatus={status}
        aiReady={aiReady}
        canSearch={canSearch}
        apiReady={!missingConfig(api).length}
        mayUseAudience={hasPermission(admin, "analytics") || settings.audience}
        telegramLinked={!!me?.telegramId}
      />
    </>
  );
}
