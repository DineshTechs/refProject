import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { PageHeader } from "@/components/admin/page-header";
import { SettingsForm } from "@/components/admin/settings-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TestButton } from "@/components/admin/test-button";
import { HomepageSectionsEditor, MenuEditor } from "./layout-editors";
import { testEmail } from "../test-actions";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Website Settings" };

export default async function WebsiteSettingsPage() {
  await requirePermissionPage("settings");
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
          <TabsTrigger value="integrations">Tracking & email</TabsTrigger>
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
              {
                type: "switch",
                name: "autoAccentColor",
                label: "Auto-pick product page color from the product image",
                hint: "On by default. New products get it when imported, existing ones within the hour. A color you set on the product's Images tab is never replaced.",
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
              { type: "switch", name: "analyticsRequiresConsent", label: "Load analytics tags (GA4, Tag Manager, Meta Pixel, Clarity) only after consent" },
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
            title="Tracking tags & site verification"
            description="Tags load on public pages only (never in admin). When “Load analytics tags only after consent” is on (Compliance tab), they load after the visitor accepts the cookie banner (Tag Manager loads at once but waits for consent through Google Consent Mode). Leave a field empty to turn that tag off."
            initial={site}
            fields={[
              {
                type: "text",
                name: "gtmContainerId",
                label: "Google Tag Manager container ID",
                placeholder: "GTM-XXXXXXX",
                hint: "Tag Manager > your container: the ID at the top, next to Workspace. It is in every public page’s HTML; with consent required, Google Consent Mode keeps it from setting tracking cookies until the visitor accepts.",
                helpUrl: "https://tagmanager.google.com/",
                helpLabel: "Open Tag Manager",
              },
              {
                type: "text",
                name: "gaMeasurementId",
                label: "GA4 Measurement ID",
                placeholder: "G-XXXXXXXXXX",
                hint: "Admin > Data streams > your web stream. Leave empty if GA4 is already a tag inside Tag Manager, or each visit is counted twice.",
                helpUrl: "https://support.google.com/analytics/answer/12270356",
              },
              {
                type: "text",
                name: "metaPixelId",
                label: "Meta (Facebook) Pixel ID",
                placeholder: "123456789012345",
                hint: "Events Manager > Data sources > your pixel. Skip it if the pixel is added through Tag Manager.",
                helpUrl: "https://www.facebook.com/business/help/952192354843755",
              },
              {
                type: "text",
                name: "clarityProjectId",
                label: "Microsoft Clarity project ID",
                placeholder: "abcd1234ef",
                hint: "Free heatmaps and session recordings. Settings > Overview > Project ID.",
                helpUrl: "https://clarity.microsoft.com/",
                helpLabel: "Open Clarity",
              },
              {
                type: "text",
                name: "gscVerification",
                label: "Google Search Console verification code",
                hint: "Add property > URL prefix > HTML tag: paste the content value (or the whole meta tag).",
                helpUrl: "https://search.google.com/search-console/welcome",
                helpLabel: "Open Search Console",
              },
              {
                type: "text",
                name: "bingVerification",
                label: "Bing Webmaster Tools verification code",
                hint: "The content value of the msvalidate.01 meta tag (Bing also powers Yahoo and DuckDuckGo results). You can also import your site from Search Console there.",
                helpUrl: "https://www.bing.com/webmasters/",
                helpLabel: "Open Bing Webmaster Tools",
              },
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
