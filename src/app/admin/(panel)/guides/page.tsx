import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { guidePath } from "@/lib/content/guide-path";
import { requirePermissionPage } from "@/lib/auth/session";
import { guidesBeingWritten } from "@/lib/content/guide-generation";
import { autoGuideStatus } from "@/lib/guides/auto";
import { GuidesInProgress } from "./guides-in-progress";

export const metadata = { title: "Guides & Gift Ideas" };

const GIFT_GROUP = { RECIPIENT: "Recipient", OCCASION: "Occasion", INTEREST: "Interest" } as const;

export default async function GuidesPage({ searchParams }: PageProps<"/admin/guides">) {
  await requirePermissionPage("guides");
  const sp = await searchParams;
  const gift = sp.kind === "gift";
  const [auto, writing] = await Promise.all([gift ? null : autoGuideStatus(), guidesBeingWritten()]);
  const guides = await db.buyingGuide.findMany({
    where: { kind: gift ? "GIFT" : "BUYING" },
    orderBy: { updatedAt: "desc" },
    include: { category: { select: { name: true } }, _count: { select: { items: true } } },
  });
  return (
    <>
      <PageHeader
        title={gift ? "Gift Ideas" : "Buying Guides"}
        description={
          gift
            ? "Gift pages (for her, birthday gifts, Diwali gifts…) built only from products you have imported. Drafts stay hidden until you add 2+ published products and publish."
            : "Editorial guides built from your imported products' verified data."
        }
        actions={
          <>
            <Button asChild variant={gift ? "default" : "outline"}>
              <Link href={gift ? "/admin/guides/new?kind=gift" : "/admin/guides/new"}>
                <Plus /> {gift ? "New gift page" : "New guide"}
              </Link>
            </Button>
            {gift ? null : (
              <Button asChild>
                <Link href="/admin/guides/auto">
                  <Sparkles /> Auto-create guides
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 flex gap-2">
        <Button asChild size="sm" variant={gift ? "outline" : "default"}>
          <Link href="/admin/guides">Buying guides</Link>
        </Button>
        <Button asChild size="sm" variant={gift ? "default" : "outline"}>
          <Link href="/admin/guides?kind=gift">Gift ideas</Link>
        </Button>
      </div>
      <GuidesInProgress key={gift ? "gift" : "buying"} initial={auto?.guides ?? []} writing={guides.some((g) => writing.has(g.id))} />
      {guides.length === 0 ? (
        <EmptyState
          title={gift ? "No gift pages yet" : "No buying guides yet"}
          description={`Create a ${gift ? "gift page" : "guide"}, add 2 or more products, and optionally generate a draft with AI.`}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>{gift ? "Group" : "Category"}</TableHead>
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
                    <div className="text-xs text-muted-foreground">{guidePath(g)}</div>
                  </TableCell>
                  <TableCell>{gift ? (g.giftType ? GIFT_GROUP[g.giftType] : "—") : (g.category?.name ?? "—")}</TableCell>
                  <TableCell>{g._count.items}</TableCell>
                  <TableCell>
                    {writing.has(g.id) ? <span className="text-xs text-muted-foreground">AI is writing…</span> : <StatusBadge value={g.status} />}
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
