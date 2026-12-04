import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Buying Guides" };

export default async function GuidesPage() {
  const guides = await db.buyingGuide.findMany({
    orderBy: { updatedAt: "desc" },
    include: { category: { select: { name: true } }, _count: { select: { items: true } } },
  });
  return (
    <>
      <PageHeader
        title="Buying Guides"
        description="Editorial guides built from your imported products' verified data."
        actions={
          <Button asChild>
            <Link href="/admin/guides/new">
              <Plus /> New guide
            </Link>
          </Button>
        }
      />
      {guides.length === 0 ? (
        <EmptyState title="No buying guides yet" description="Create a guide, add 2 or more products, and optionally generate a draft with AI." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Products</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>SEO</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {guides.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>
                    <Link href={`/admin/guides/${g.id}`} className="font-medium hover:underline">
                      {g.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">/guides/{g.slug}</div>
                  </TableCell>
                  <TableCell>{g.category?.name ?? "—"}</TableCell>
                  <TableCell>{g._count.items}</TableCell>
                  <TableCell>
                    <StatusBadge value={g.status} />
                  </TableCell>
                  <TableCell>
                    <ScoreBadge score={g.seoScore} />
                  </TableCell>
                  <TableCell className="text-xs">{formatDate(g.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
