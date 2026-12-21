import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatNumber } from "@/lib/format";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Comparisons" };

export default async function ComparisonsPage() {
  await requirePermissionPage("comparisons");
  const rows = await db.comparison.findMany({
    orderBy: { updatedAt: "desc" },
    include: { items: { orderBy: { position: "asc" }, include: { product: { select: { title: true } } } } },
  });
  return (
    <>
      <PageHeader
        title="Comparisons"
        description="Side-by-side pages built from verified specifications. Visitors can also compare products themselves on /compare."
        actions={
          <Button asChild>
            <Link href="/admin/comparisons/new">
              <Plus /> New comparison
            </Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No comparisons yet" description="Pick 2 to 4 products to create an indexable comparison page." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Products</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Views</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/admin/comparisons/${c.id}`} className="font-medium hover:underline">
                      {c.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">/compare/{c.slug}</div>
                  </TableCell>
                  <TableCell className="max-w-sm truncate text-xs">{c.items.map((i) => i.product.title).join(" · ")}</TableCell>
                  <TableCell>
                    <StatusBadge value={c.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(c.viewCount)}</TableCell>
                  <TableCell className="text-xs">{formatDate(c.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
