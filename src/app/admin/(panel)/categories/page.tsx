import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePermissionPage } from "@/lib/auth/session";
import { TestButton } from "@/components/admin/test-button";
import { addStandardCategoriesAction } from "./actions";

export const metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requirePermissionPage("categories");
  const cats = await db.category.findMany({
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: true, primaryProducts: true, children: true } } },
  });
  const byParent = new Map<string | null, typeof cats>();
  for (const c of cats) byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c]);
  const rows: { cat: (typeof cats)[number]; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const c of byParent.get(parent) ?? []) {
      rows.push({ cat: c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);

  return (
    <>
      <PageHeader
        title="Categories"
        description="Unlimited nesting. Each category gets its own SEO landing page at /category/slug."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <TestButton label="Add missing categories" run={addStandardCategoriesAction} />
            <Button asChild>
              <Link href="/admin/categories/new">
                <Plus /> New category
              </Link>
            </Button>
          </div>
        }
      />
      <div className="overflow-x-auto rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead className="text-right">Products</TableHead>
              <TableHead>Flags</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ cat, depth }) => (
              <TableRow key={cat.id}>
                <TableCell>
                  <Link href={`/admin/categories/${cat.id}`} className="font-medium hover:underline" style={{ paddingLeft: depth * 20 }}>
                    {depth > 0 ? "↳ " : ""}
                    {cat.name}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">/category/{cat.slug}</TableCell>
                <TableCell className="text-right tabular-nums">{cat._count.products}</TableCell>
                <TableCell className="space-x-1">
                  {cat.isFeatured ? <Badge variant="secondary">Featured</Badge> : null}
                  {!cat.isActive ? <Badge variant="outline">Hidden</Badge> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
