import { revalidatePath } from "next/cache";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, requirePermissionPage } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: "Inbox" };

async function markRead(fd: FormData) {
  "use server";
  await requirePermission("inbox");
  const id = String(fd.get("id"));
  await db.contactMessage.update({ where: { id }, data: { isRead: fd.get("read") === "1" } });
  revalidatePath("/admin/pages/inbox");
}

async function removeMessage(fd: FormData) {
  "use server";
  const admin = await requirePermission("inbox");
  const id = String(fd.get("id"));
  await db.contactMessage.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "contact.delete", entityType: "ContactMessage", entityId: id });
  revalidatePath("/admin/pages/inbox");
}

export default async function InboxPage() {
  await requirePermissionPage("inbox");
  const [messages, subs] = await Promise.all([
    db.contactMessage.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    db.newsletterSubscriber.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const active = subs.find((s) => s.status === "ACTIVE")?._count._all ?? 0;
  return (
    <>
      <PageHeader title="Inbox" description="Messages from the contact form and newsletter sign-ups." />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {messages.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">No messages yet.</CardContent>
            </Card>
          ) : (
            messages.map((m) => (
              <Card key={m.id} className={m.isRead ? "opacity-70" : ""}>
                <CardHeader>
                  <CardTitle className="text-base">{m.subject || "(no subject)"}</CardTitle>
                  <CardDescription>
                    {m.name} · <a href={`mailto:${m.email}`} className="underline">{m.email}</a> · {formatDateTime(m.createdAt)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm whitespace-pre-wrap">{m.message}</p>
                  <div className="flex gap-2">
                    <form action={markRead}>
                      <input type="hidden" name="id" value={m.id} />
                      <input type="hidden" name="read" value={m.isRead ? "0" : "1"} />
                      <Button size="sm" variant="outline" type="submit">
                        Mark as {m.isRead ? "unread" : "read"}
                      </Button>
                    </form>
                    <form action={removeMessage}>
                      <input type="hidden" name="id" value={m.id} />
                      <Button size="sm" variant="ghost" className="text-red-600" type="submit">
                        Delete
                      </Button>
                    </form>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Newsletter</CardTitle>
            <CardDescription>Subscribers who gave consent on the site.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>Active subscribers: {formatNumber(active)}</div>
            <Button asChild variant="outline" size="sm">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download from a route handler, not a page */}
              <a href="/api/admin/subscribers/export">
                <Download /> Export CSV
              </a>
            </Button>
            <p className="text-xs text-muted-foreground">Send emails with your own email service; this site stores sign-ups and consent time only.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
