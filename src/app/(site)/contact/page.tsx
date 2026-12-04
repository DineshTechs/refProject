import { getSiteConfig } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ContactForm } from "@/components/site/forms";

export async function generateMetadata() {
  return buildMetadata({ title: "Contact us", path: "/contact", description: "Questions, corrections or feedback? Send us a message." });
}

export default async function ContactPage() {
  const { baseUrl, site } = await getSiteConfig();
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Contact" }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">Contact us</h1>
      <p className="mb-6 text-muted-foreground">
        Spotted an error or have a question about a product page? Send us a message.
        {site.contactEmail ? (
          <>
            {" "}
            You can also email{" "}
            <a href={`mailto:${site.contactEmail}`} className="text-primary underline">
              {site.contactEmail}
            </a>
            .
          </>
        ) : null}{" "}
        We cannot help with Amazon orders, deliveries or returns; please contact Amazon.in customer service for those.
      </p>
      <ContactForm />
    </div>
  );
}
