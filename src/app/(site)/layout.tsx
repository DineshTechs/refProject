import Link from "next/link";
import { Suspense } from "react";
import { Menu } from "lucide-react";
import { getMenus, getSiteConfig } from "@/lib/public/data";
import { SearchBox } from "@/components/site/search-box";
import { ConsentAndAnalytics, CookieSettingsButton } from "@/components/site/consent";
import { CompareTray } from "@/components/site/compare-tray";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** Public pages show live catalogue data (publish, unpublish, Amazon refresh), so render per request. */
export const dynamic = "force-dynamic";

function FooterColumn({ title, links }: { title: string; links: { id: string; label: string; href: string }[] }) {
  return (
    <div>
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <ul className="space-y-1.5">
        {links.map((c) => (
          <li key={c.id}>
            <Link href={c.href} className="text-sm text-muted-foreground hover:text-foreground hover:underline">
              {c.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const [{ site, compliance }, menus] = await Promise.all([getSiteConfig(), getMenus()]);
  const year = new Date().getFullYear();

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
          <Sheet>
            <SheetTrigger className="rounded-md p-2 md:hidden" aria-label="Open menu">
              <Menu className="size-5" />
            </SheetTrigger>
            <SheetContent side="left" className="w-72">
              <SheetHeader>
                <SheetTitle>{site.name}</SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1 px-4" aria-label="Mobile">
                {menus.header.map((m) => (
                  <div key={m.id}>
                    <Link href={m.href} className="block rounded-md px-2 py-2 text-sm font-medium hover:bg-muted">
                      {m.label}
                    </Link>
                    {m.children.map((c) => (
                      <Link key={c.id} href={c.href} className="block rounded-md py-1.5 pl-5 text-sm text-muted-foreground hover:bg-muted">
                        {c.label}
                      </Link>
                    ))}
                  </div>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
          <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
            {site.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={site.logoUrl} alt={site.name} className="h-8 w-auto" />
            ) : (
              <span className="text-lg">{site.name}</span>
            )}
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {menus.header.map((m) => (
              <div key={m.id} className="group relative">
                <Link href={m.href} className="rounded-md px-3 py-2 text-sm font-medium text-foreground/80 hover:bg-muted hover:text-foreground">
                  {m.label}
                </Link>
                {m.children.length ? (
                  <div className="invisible absolute top-full left-0 z-50 min-w-48 rounded-lg border bg-popover p-1 opacity-0 shadow-lg transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                    {m.children.map((c) => (
                      <Link key={c.id} href={c.href} className="block rounded-md px-3 py-2 text-sm hover:bg-muted">
                        {c.label}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </nav>
          <SearchBox className="ml-auto w-full max-w-xs lg:max-w-sm" />
        </div>
      </header>

      <main id="main" className="flex-1">
        {children}
      </main>

      <footer className="mt-16 border-t bg-muted/40">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-[2fr_3fr]">
          <div className="space-y-3">
            <div className="text-lg font-semibold">{site.name}</div>
            {site.tagline ? <p className="text-sm text-muted-foreground">{site.tagline}</p> : null}
            <p className="text-sm font-medium">{compliance.associateStatement}</p>
            <p className="text-xs text-muted-foreground">{compliance.independenceStatement}</p>
          </div>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
            <FooterColumn title="Explore" links={menus.header.map((m) => ({ id: m.id, label: m.label, href: m.href }))} />
            {menus.footer.some((m) => !m.children.length) ? (
              <FooterColumn title="Information" links={menus.footer.filter((m) => !m.children.length)} />
            ) : null}
            {menus.footer
              .filter((m) => m.children.length)
              .map((m) => (
                <FooterColumn key={m.id} title={m.label} links={m.children} />
              ))}
          </div>
        </div>
        <div className="border-t">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-muted-foreground">
            <span>
              © {year} {site.organizationName || site.name}. Amazon, Amazon.in and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.
            </span>
            <CookieSettingsButton className="underline-offset-4 hover:underline" />
          </div>
        </div>
      </footer>
      <CompareTray />
      <Suspense fallback={null}>
        <ConsentAndAnalytics gaId={site.gaMeasurementId} gtmId={site.gtmContainerId} metaPixelId={site.metaPixelId} clarityId={site.clarityProjectId} requireConsent={compliance.analyticsRequiresConsent} showBanner={compliance.showCookieBanner} />
      </Suspense>
    </>
  );
}
