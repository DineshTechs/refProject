import Link from "next/link";
import { Inbox, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Pages" };

export default async function PagesList() {
  await requirePermissionPage("pages");
  const [pages, unread] = await Promise.all([
    db.page.findMany({ orderBy: [{ type: "asc" }, { updatedAt: "desc" }] }),
    db.contactMessage.count({ where: { isRead: false } }),
  ]);
  return (
    <>
      <PageHeader
        title="Pages"
        description="About, legal pages and blog posts. Legal pages support {{siteName}}, {{contactEmail}} and {{siteUrl}} placeholders."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/pages/inbox">
                <Inbox /> Inbox{unread ? ` (${unread})` : ""}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/pages/new">
                <Plus /> New page
              </Link>
            </Button>
          </>
        }
      />
      <div className="overflow-x-auto rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link href={`/admin/pages/${p.id}`} className="font-medium hover:underline">
                    {p.title}
                  </Link>
                  <div className="text-xs text-muted-foreground">{p.type === "BLOG" ? `/blog/${p.slug}` : `/${p.slug}`}</div>
                </TableCell>
                <TableCell className="text-xs">{p.type.toLowerCase()}</TableCell>
                <TableCell>
                  <StatusBadge value={p.status} />
                </TableCell>
                <TableCell className="text-xs">{formatDate(p.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
