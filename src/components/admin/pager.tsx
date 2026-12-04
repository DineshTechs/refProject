import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Pager({
  page,
  pageCount,
  basePath,
  params,
}: {
  page: number;
  pageCount: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  if (pageCount <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    if (p > 1) sp.set("page", String(p));
    const q = sp.toString();
    return q ? `${basePath}?${q}` : basePath;
  };
  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      <span className="text-muted-foreground">
        Page {page} of {pageCount}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" asChild disabled={page <= 1}>
          {page <= 1 ? <span>Previous</span> : <Link href={href(page - 1)}>Previous</Link>}
        </Button>
        <Button variant="outline" size="sm" asChild disabled={page >= pageCount}>
          {page >= pageCount ? <span>Next</span> : <Link href={href(page + 1)}>Next</Link>}
        </Button>
      </div>
    </div>
  );
}
