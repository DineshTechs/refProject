"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { activeEntry, activeTab, visibleNav, type NavAccess } from "./nav";

function NavLinks({ access, onNavigate }: { access: NavAccess; onNavigate?: () => void }) {
  const pathname = usePathname();
  const sections = visibleNav(access);
  const current = activeEntry(sections, pathname);
  return (
    <nav aria-label="Admin" className="space-y-3 p-2 pb-6">
      {sections.map((section) => (
        <div key={section.title ?? "top"}>
          {section.title ? <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{section.title}</h2> : null}
          <ul className="space-y-0.5">
            {section.entries.map((entry) => {
              const active = entry === current;
              const Icon = entry.icon;
              return (
                <li key={entry.label}>
                  <Link
                    href={entry.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors lg:py-1.5",
                      active ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    {entry.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AdminSidebar({ access }: { access: NavAccess }) {
  return (
    <aside className="hidden w-60 shrink-0 border-r bg-background lg:block">
      <div className="sticky top-0 max-h-screen overflow-y-auto">
        <div className="flex h-14 items-center border-b px-5 font-semibold">Affiliate Admin</div>
        <NavLinks access={access} />
      </div>
    </aside>
  );
}

export function AdminMobileNav({ access }: { access: NavAccess }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-64 gap-0 p-0">
        <SheetTitle className="flex h-14 shrink-0 items-center border-b px-5">Affiliate Admin</SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavLinks access={access} onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Tabs between pages that share one menu line, such as the ways to add products. */
export function SectionTabs({ access }: { access: NavAccess }) {
  const pathname = usePathname();
  const kind = useSearchParams().get("kind");
  const entry = activeEntry(visibleNav(access), pathname);
  const tab = activeTab(entry, pathname, kind);
  const current = useRef<HTMLAnchorElement>(null);
  const href = tab?.href;

  // On a phone the open tab can be off the side of the screen.
  useEffect(() => {
    const link = current.current;
    const bar = link?.parentElement;
    if (link && bar) bar.scrollLeft = link.offsetLeft - bar.offsetLeft - 16;
  }, [href]);

  if (!entry?.tabs || !tab || entry.tabs.length < 2) return null;
  return (
    <nav aria-label={entry.label} className="-mx-4 -mt-2 mb-5 flex gap-1 overflow-x-auto border-b px-4 md:-mx-6 md:-mt-4 md:px-6">
      {entry.tabs.map((t) => {
        const active = t === tab;
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            ref={active ? current : undefined}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors",
              active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
