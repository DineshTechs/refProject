import Link from "next/link";
import { ImageOff } from "lucide-react";
import type { ProductView } from "@/lib/public/product";
import { BuyButton, PriceBlock } from "./affiliate";

/** Side-by-side table of verified specifications (only fresh/verified data, as on product pages). */
export function ComparisonTable({ views, disclaimer }: { views: ProductView[]; disclaimer: string }) {
  const names: string[] = [];
  for (const v of views) for (const s of v.specs) if (!names.some((n) => n.toLowerCase() === s.name.toLowerCase())) names.push(s.name);
  const val = (v: ProductView, n: string) => v.specs.find((s) => s.name.toLowerCase() === n.toLowerCase())?.value ?? "—";
  const rowDiffers = (n: string) => new Set(views.map((v) => val(v, n).toLowerCase())).size > 1;

  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[640px] table-fixed text-sm">
        <thead>
          <tr>
            <th scope="col" className="w-40 bg-muted/30 p-3 text-left align-bottom text-muted-foreground">
              <span className="sr-only">Attribute</span>
            </th>
            {views.map((v) => {
              const img = v.images[0];
              return (
                <th key={v.product.id} scope="col" className="p-3 text-left align-top font-normal">
                  <Link href={`/product/${v.product.slug}`} className="mb-2 flex h-28 items-center justify-center rounded-lg bg-white p-2">
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img.url} alt={img.alt || v.product.title} loading="lazy" className="max-h-full max-w-full object-contain" />
                    ) : (
                      <ImageOff className="size-8 text-muted-foreground/40" />
                    )}
                  </Link>
                  <Link href={`/product/${v.product.slug}`} className="line-clamp-3 font-medium hover:underline">
                    {v.product.title}
                  </Link>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr className="border-t">
            <th scope="row" className="bg-muted/30 p-3 text-left font-medium text-muted-foreground">
              Brand
            </th>
            {views.map((v) => (
              <td key={v.product.id} className="p-3">
                {v.product.brand ?? "—"}
              </td>
            ))}
          </tr>
          {names.map((n) => (
            <tr key={n} className="border-t">
              <th scope="row" className="bg-muted/30 p-3 text-left font-medium text-muted-foreground">
                {n}
              </th>
              {views.map((v) => (
                <td key={v.product.id} className={rowDiffers(n) ? "p-3 font-medium" : "p-3"}>
                  {val(v, n)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t">
            <th scope="row" className="bg-muted/30 p-3 text-left font-medium text-muted-foreground">
              Price
            </th>
            {views.map((v) => (
              <td key={v.product.id} className="space-y-2 p-3 align-top">
                {v.offer ? <PriceBlock display={v.offer.display} at={v.offer.at} disclaimer={disclaimer} /> : null}
                {v.link ? <BuyButton linkId={v.link.id} appUrl={v.link.appUrl} placement="compare" size="sm" storeLabel={v.storeLabel} /> : <span className="text-muted-foreground">—</span>}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      {names.length === 0 ? <p className="border-t p-4 text-sm text-muted-foreground">Verified specifications are not available for these products yet.</p> : null}
    </div>
  );
}
