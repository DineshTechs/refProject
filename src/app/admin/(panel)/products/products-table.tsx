"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Loader2, MoreHorizontal } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { bulkProductAction, replaceAffiliateTagAction } from "./actions";

type Row = {
  id: string;
  title: string;
  slug: string;
  asin: string;
  status: string;
  completeness: string;
  dataSource: string;
  seoScore: number | null;
  isFeatured: boolean;
  isTrending: boolean;
  isRecommended: boolean;
  updatedAt: string;
  image: string | null;
  category: string | null;
  clicks: number;
  /** Only filled in for owners and admins. */
  link?: { tag: string | null; owner: string | null; state: "known" | "unknown" | "none" };
  addedBy?: string | null;
};

export type TagOption = { tag: string; owner: string };

export function ProductsTable({
  products,
  categories,
  tagOptions,
}: {
  products: Row[];
  categories: { id: string; name: string }[];
  /** Present only for owners and admins, who may see and change affiliate tags. */
  tagOptions?: TagOption[];
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const router = useRouter();
  const all = selected.size === products.length && products.length > 0;

  const run = (input: Parameters<typeof bulkProductAction>[0], confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    start(async () => {
      const res = await bulkProductAction(input);
      if (res.ok) {
        toast.success(res.message ?? "Done");
        setSelected(new Set());
      } else toast.error(res.error);
      router.refresh();
    });
  };
  const ids = [...selected];
  const replaceTag = (tag: string | null) => {
    const t = (tag ?? window.prompt("Tracking ID to put on the selected products (for example yourname-21):") ?? "").trim();
    if (!t) return;
    if (!window.confirm(`Set tracking ID "${t}" on every affiliate link of ${ids.length} product(s)? Their current tags are replaced.`)) return;
    start(async () => {
      const res = await replaceAffiliateTagAction({ ids, tag: t });
      if (res.ok) {
        toast.success(res.message ?? "Done");
        setSelected(new Set());
      } else toast.error(res.error);
      router.refresh();
    });
  };

  return (
    <div className="rounded-lg border bg-background">
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        <span className="px-2 text-sm text-muted-foreground">{selected.size} selected</span>
        <Button size="sm" variant="outline" disabled={!selected.size || pending} onClick={() => run({ action: "publish", ids })}>
          Publish
        </Button>
        <Button size="sm" variant="outline" disabled={!selected.size || pending} onClick={() => run({ action: "draft", ids })}>
          Unpublish
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" disabled={!selected.size || pending}>
              Bulk edit
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Set category</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                {categories.map((c) => (
                  <DropdownMenuItem key={c.id} onSelect={() => run({ action: "category", ids, categoryId: c.id })}>
                    {c.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Homepage flags</DropdownMenuLabel>
            {(
              [
                ["isFeatured", "Featured"],
                ["isTrending", "Trending"],
                ["isRecommended", "Editor's pick"],
              ] as const
            ).map(([flag, label]) => (
              <DropdownMenuSub key={flag}>
                <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onSelect={() => run({ action: "flag", ids, flag, value: true })}>Turn on</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => run({ action: "flag", ids, flag, value: false })}>Turn off</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => run({ action: "archive", ids })}>Archive</DropdownMenuItem>
            <DropdownMenuItem
              className="text-destructive"
              onSelect={() => run({ action: "delete", ids }, `Permanently delete ${ids.length} product(s)? This cannot be undone.`)}
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {tagOptions ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={!selected.size || pending}>
                Replace affiliate tag
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Set this tracking ID on the selected products</DropdownMenuLabel>
              {tagOptions.map((o) => (
                <DropdownMenuItem key={o.tag} onSelect={() => replaceTag(o.tag)}>
                  {o.tag} <span className="text-muted-foreground">· {o.owner}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => replaceTag(null)}>Another tracking ID…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={all}
                  onCheckedChange={(v) => setSelected(v ? new Set(products.map((p) => p.id)) : new Set())}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Category</TableHead>
              {tagOptions ? <TableHead>Affiliate tag</TableHead> : null}
              <TableHead className="text-center">SEO</TableHead>
              <TableHead className="text-right">Clicks</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((p) => (
              <TableRow key={p.id} data-state={selected.has(p.id) ? "selected" : undefined}>
                <TableCell>
                  <Checkbox
                    checked={selected.has(p.id)}
                    onCheckedChange={(v) => {
                      const next = new Set(selected);
                      if (v) next.add(p.id);
                      else next.delete(p.id);
                      setSelected(next);
                    }}
                    aria-label={`Select ${p.title}`}
                  />
                </TableCell>
                <TableCell className="max-w-md">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border bg-white">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image} alt="" className="max-h-full max-w-full object-contain" loading="lazy" />
                      ) : (
                        <span className="text-[10px] text-muted-foreground">No img</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <Link href={`/admin/products/${p.id}`} className="line-clamp-2 font-medium hover:underline">
                        {p.title}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {p.asin}
                        {p.isFeatured ? " · Featured" : ""}
                        {p.isTrending ? " · Trending" : ""}
                        {p.isRecommended ? " · Pick" : ""}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge value={p.status} />
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <StatusBadge value={p.completeness} />
                    <span className="text-[11px] text-muted-foreground">{p.dataSource === "CREATORS_API" ? "Amazon API" : "Manual"}</span>
                  </div>
                </TableCell>
                <TableCell className="text-sm">{p.category ?? <span className="text-muted-foreground">—</span>}</TableCell>
                {tagOptions ? (
                  <TableCell className="text-xs">
                    {p.link?.state === "known" ? (
                      <>
                        <code>{p.link.tag}</code>
                        <div className="text-muted-foreground">{p.link.owner}</div>
                      </>
                    ) : p.link?.state === "unknown" ? (
                      <>
                        <code>{p.link.tag}</code>
                        <div className="text-amber-700">Unknown owner</div>
                      </>
                    ) : (
                      <span className="text-amber-700">No tag</span>
                    )}
                    {p.addedBy ? <div className="text-muted-foreground">Added by {p.addedBy}</div> : null}
                  </TableCell>
                ) : null}
                <TableCell className="text-center">
                  <ScoreBadge score={p.seoScore} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{p.clicks}</TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Row actions">
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/admin/products/${p.id}`}>Edit</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/admin/products/${p.id}/preview`} target="_blank">
                          Preview <ExternalLink className="ml-auto" />
                        </Link>
                      </DropdownMenuItem>
                      {p.status === "PUBLISHED" ? (
                        <DropdownMenuItem asChild>
                          <Link href={`/product/${p.slug}`} target="_blank">
                            View live <ExternalLink className="ml-auto" />
                          </Link>
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      {p.status !== "PUBLISHED" ? (
                        <DropdownMenuItem onSelect={() => run({ action: "publish", ids: [p.id] })}>Publish</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => run({ action: "draft", ids: [p.id] })}>Unpublish</DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        className="text-destructive"
                        onSelect={() => run({ action: "delete", ids: [p.id] }, `Permanently delete "${p.title}"? This cannot be undone.`)}
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
