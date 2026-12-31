import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, LogOut } from "lucide-react";
import { requireAdmin } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { AdminMobileNav, AdminSidebar, SectionTabs } from "@/components/admin/admin-nav";
import { CsrfProvider } from "@/components/admin/csrf";
import { TelegramShell } from "@/components/admin/telegram-shell";
import { Button } from "@/components/ui/button";
import { logout } from "../login/actions";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Admin" },
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const admin = await requireAdmin();
  const access = { role: admin.role, permissions: admin.permissions };
  return (
    <CsrfProvider token={admin.csrfToken}>
      <TelegramShell />
      <div className="flex min-h-screen bg-muted/30">
        <AdminSidebar access={access} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
            <AdminMobileNav access={access} />
            <div className="flex-1" />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/" target="_blank" rel="noopener">
                <ExternalLink /> View site
              </Link>
            </Button>
            <Link href="/admin/account" className="hidden text-sm text-muted-foreground underline-offset-4 hover:underline sm:inline" title="My account: password and signed-in devices">
              {admin.name}
              {admin.role === "OWNER" || admin.role === "ADMIN" ? null : ` · ${ROLE_LABELS[admin.role]}`}
            </Link>
            <form action={logout}>
              <Button variant="outline" size="sm" type="submit">
                <LogOut /> Sign out
              </Button>
            </form>
          </header>
          <main className="flex-1 p-4 md:p-6">
            <SectionTabs access={access} />
            {children}
          </main>
        </div>
      </div>
    </CsrfProvider>
  );
}
