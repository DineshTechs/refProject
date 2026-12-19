import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TestButton } from "@/components/admin/test-button";
import { HomepageSectionsEditor, MenuEditor } from "./layout-editors";
import { testEmail } from "../test-actions";
import { requireStaffPage } from "@/lib/auth/session";

export const metadata = { title: "Website Settings" };

export default async function WebsiteSettingsPage() {
  await requireStaffPage();
  const [site, seo, publishing, compliance, smtp, google, smtpPw, gsa, sections, menu] = await Promise.all([
    getSettings("site"),
    getSettings("seo"),
    getSettings("publishing"),
    getSettings("compliance"),
    getSettings("smtp"),
    getSettings("google"),
    secretStatus("smtp", "password"),
    secretStatus("google", "serviceAccountJson"),
    db.homepageSection.findMany({ orderBy: { position: "asc" } }),
    db.menuItem.findMany({ orderBy: [{ location: "asc" }, { position: "asc" }] }),
  ]);

  return (
    <>
      <PageHeader title="Website Settings" description="Branding, SEO defaults, compliance text, homepage layout and integrations." />
      <Tabs defaultValue="general">
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="seo">SEO defaults</TabsTrigger>
          <TabsTrigger value="publishing">Publishing</TabsTrigger>
          <TabsTrigger value="compliance">Compliance</TabsTrigger>
          <TabsTrigger value="homepage">Homepage</TabsTrigger>
          <TabsTrigger value="menus">Menus</TabsTrigger>
          <TabsTrigger value="integrations">Google & email</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <SettingsForm
            group="site"
            title="General"
            initial={site}
            fields={[
              { type: "text", name: "name", label: "Website name" },
              { type: "text", name: "tagline", label: "Tagline" },
              { type: "url", name: "url", label: "Website URL", hint: "Used for canonical URLs and sitemaps, e.g. https://example.in" },
              { type: "text", name: "organizationName", label: "Organization / owner name", hint: "Used in Organization structured data." },
              { type: "url", name: "logoUrl", label: "Logo URL" },
              { type: "url", name: "faviconUrl", label: "Favicon URL" },
              { type: "email", name: "contactEmail", label: "Contact email" },
              { type: "select", name: "defaultLanguage", label: "Default language", options: [{ value: "en", label: "English" }, { value: "hi", label: "Hindi" }] },
              { type: "url", name: "social.twitter", label: "X / Twitter URL" },
              { type: "url", name: "social.facebook", label: "Facebook URL" },
              { type: "url", name: "social.instagram", label: "Instagram URL" },
              { type: "url", name: "social.youtube", label: "YouTube URL" },
              { type: "url", name: "social.linkedin", label: "LinkedIn URL" },
            ]}
          />
        </TabsContent>

        <TabsContent value="seo">
          <SettingsForm
            group="seo"
            title="SEO defaults"
            initial={seo}
            fields={[
              { type: "text", name: "titleTemplate", label: "Title template", hint: "%s = page title, {site} = website name" },
              { type: "textarea", name: "defaultMetaDescription", label: "Default meta description" },
              { type: "url", name: "defaultOgImage", label: "Default social share image URL" },
              { type: "text", name: "twitterHandle", label: "X / Twitter handle", placeholder: "@yoursite" },
              { type: "number", name: "productsPerSitemap", label: "URLs per sitemap file", min: 100, max: 50000 },
              { type: "switch", name: "noindexSite", label: "Hide entire site from search engines (staging)" },
            ]}
          />
        </TabsContent>

        <TabsContent value="publishing">
          <SettingsForm
            group="publishing"
            title="Publishing rules"
            initial={publishing}
            fields={[
              {
                type: "select",
                name: "defaultImportMode",
                label: "Default import action",
                options: [
                  { value: "DRAFT", label: "Save as draft for review" },
                  { value: "PUBLISH", label: "Publish automatically when complete" },
                ],
              },
              { type: "number", name: "minSeoScoreToPublish", label: "Minimum SEO score to publish", min: 0, max: 100 },
              {
                type: "switch",
                name: "allowPublishIncomplete",
                label: "Allow publishing products with missing fields",
                hint: "Affiliate link and title are always required.",
              },
            ]}
          />
        </TabsContent>

        <TabsContent value="compliance">
          <SettingsForm
            group="compliance"
            title="Compliance & disclosures"
            description="Shown next to affiliate links, in the footer and on product pages."
            initial={compliance}
            fields={[
              { type: "textarea", name: "associateStatement", label: "Amazon Associate statement", rows: 2 },
              { type: "textarea", name: "flipkartStatement", label: "Flipkart affiliate statement (shown when a Flipkart link is on the page)", rows: 2 },
              { type: "textarea", name: "disclosureText", label: "Affiliate disclosure (near purchase buttons)", rows: 3 },
              { type: "textarea", name: "independenceStatement", label: "Independence statement", rows: 2 },
              { type: "textarea", name: "priceDisclaimer", label: "Price & availability disclaimer", rows: 2 },
              { type: "switch", name: "showCookieBanner", label: "Show cookie consent banner" },
              { type: "switch", name: "analyticsRequiresConsent", label: "Load Google Analytics only after consent" },
              { type: "number", name: "clickRetentionDays", label: "Keep click & page-view records (days)", min: 30, max: 1095 },
            ]}
          />
        </TabsContent>

        <TabsContent value="homepage">
          <HomepageSectionsEditor
            sections={sections.map((s) => ({ id: s.id, type: s.type, title: s.title ?? "", subtitle: s.subtitle ?? "", enabled: s.enabled, position: s.position, limit: s.limit }))}
          />
        </TabsContent>

        <TabsContent value="menus">
          <MenuEditor items={menu.map((m) => ({ id: m.id, location: m.location, label: m.label, href: m.href, position: m.position }))} />
        </TabsContent>

        <TabsContent value="integrations" className="space-y-4">
          <SettingsForm
            group="site"
            title="Google Analytics & Search Console verification"
            initial={site}
            fields={[
              { type: "text", name: "gaMeasurementId", label: "GA4 Measurement ID", placeholder: "G-XXXXXXXXXX" },
              { type: "text", name: "gscVerification", label: "Search Console HTML-tag verification code", hint: "The content value of the google-site-verification meta tag." },
              { type: "text", name: "bingVerification", label: "Bing Webmaster Tools verification code", hint: "The content value of the msvalidate.01 meta tag (Bing also powers Yahoo and DuckDuckGo results)." },
            ]}
          />
          <SettingsForm
            group="google"
            title="Search Console API (reporting)"
            description="Optional, read-only. Create a Google Cloud service account, enable the Search Console API, and add the service account email as a user on your property. Clicks, impressions and top queries then appear in SEO Manager > Search Console."
            initial={google}
            fields={[
              { type: "text", name: "searchConsoleProperty", label: "Property", hint: "e.g. sc-domain:example.in or https://example.in/" },
              { type: "secret", name: "serviceAccountJson", label: "Service account JSON key", status: gsa, multiline: true },
            ]}
          />
          <SettingsForm
            group="smtp"
            title="SMTP (email)"
            description="Optional. When set, each contact-form message is also emailed to you (messages are always kept in Admin > Pages > Inbox), and admin sign-in asks for a 6-digit code emailed to the admin's own address. Send a test email before signing out."
            initial={smtp}
            fields={[
              { type: "text", name: "host", label: "SMTP host" },
              { type: "number", name: "port", label: "Port", min: 1, max: 65535 },
              { type: "switch", name: "secure", label: "Use TLS (port 465)" },
              { type: "text", name: "user", label: "Username" },
              { type: "secret", name: "password", label: "Password", status: smtpPw },
              { type: "text", name: "from", label: "From address", placeholder: "Site <no-reply@example.in>" },
              { type: "email", name: "notifyEmail", label: "Send notifications to" },
            ]}
          />
          <TestButton label="Send test email" run={testEmail} />
        </TabsContent>
      </Tabs>
    </>
  );
}
