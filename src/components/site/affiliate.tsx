import { ExternalLink, Info } from "lucide-react";
import { formatPriceTimestamp } from "@/lib/format";
import type { ComparisonRow, StoreKey } from "@/lib/public/price-compare";
import { cn } from "@/lib/utils";
import { StoreLink } from "./store-link";

const STORE_COLOR: Record<StoreKey, string> = {
  amazon: "bg-[var(--buy)] text-black",
  flipkart: "bg-[#2874f0] text-white",
  myntra: "bg-[#d1175a] text-white",
};

/**
 * Outbound store button. It points at /go/<linkId>, which records the click
 * and then redirects (302) to the store, through Cuelinks where that is set up. On phones it
 * points at `appUrl` (see appLinkUrl) so the store's app can open. The
 * button is a plain, visible link: no auto-clicks, no hidden links.
 */
export function BuyButton({
  linkId,
  appUrl,
  placement,
  storeLabel = "Amazon.in",
  className,
  size = "lg",
  store = "amazon",
  short = false,
}: {
  linkId: string;
  appUrl: string | null;
  placement: string;
  storeLabel?: string;
  className?: string;
  size?: "lg" | "sm";
  store?: StoreKey;
  /** Show only the store's name, where several buttons share one row on a phone. */
  short?: boolean;
}) {
  return (
    <StoreLink
      goUrl={`/go/${linkId}?pl=${encodeURIComponent(placement)}`}
      appUrl={appUrl}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-semibold shadow-sm transition hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        STORE_COLOR[store],
        size === "lg" ? "h-12 px-6 text-base" : "h-9 px-4 text-sm",
        className,
      )}
    >
      <span>
        <span className={short ? "sr-only" : undefined}>Check Price on </span>
        {storeLabel}
      </span>{" "}
      <ExternalLink className="size-4" aria-hidden />
    </StoreLink>
  );
}

/** Small disclosure shown next to every affiliate button. */
export function InlineDisclosure({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{text}</span>
    </p>
  );
}

/** Price with its mandatory timestamp and disclaimer. Only rendered when the offer is fresh. */
export function PriceBlock({
  display,
  at,
  availability,
  disclaimer,
  className,
}: {
  display: string;
  at: Date;
  availability?: string | null;
  disclaimer: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <div className="text-2xl font-semibold tracking-tight">{display}</div>
      {availability ? <div className="text-sm text-emerald-700">{availability}</div> : null}
      <p className="text-xs text-muted-foreground">
        Price on Amazon.in as of {formatPriceTimestamp(at)}. {disclaimer}
      </p>
    </div>
  );
}

/**
 * The stores side by side. Each store shows its API price with the
 * time it was checked, or a Check Price button when no fresh price exists.
 */
export function PriceComparison({
  rows,
  allPriced,
  disclaimer,
  placement = "compare-prices",
}: {
  rows: ComparisonRow[];
  allPriced: boolean;
  disclaimer: string;
  placement?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{rows.length > 1 ? "Compare prices before you buy" : "Price"}</div>
      <ul className="divide-y overflow-hidden rounded-lg border bg-background">
        {rows.map((r) => (
          <li key={r.store} className={cn("flex flex-wrap items-center gap-3 p-3", r.lowest && "bg-emerald-50")}>
            <div className="min-w-[10rem] flex-1">
              <div className="flex items-center gap-2 font-medium">
                {r.label}
                {r.lowest ? <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">Lower price</span> : null}
              </div>
              {r.price ? (
                <div className="text-sm">
                  <span className="text-lg font-semibold tracking-tight">{r.price.display}</span>
                  {r.price.mrp ? <span className="ml-2 text-muted-foreground line-through">{r.price.mrp}</span> : null}
                  {r.inStock === false ? <span className="ml-2 text-red-700">Out of stock</span> : null}
                  {r.difference ? <span className="ml-2 text-muted-foreground">₹{r.difference.toLocaleString("en-IN")} more</span> : null}
                  <div className="text-xs text-muted-foreground">Price as of {formatPriceTimestamp(r.price.at)}</div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">See today&apos;s price on {r.label}</div>
              )}
            </div>
            <BuyButton linkId={r.linkId} appUrl={r.appUrl} placement={`${placement}-${r.store}`} storeLabel={r.label} store={r.store} size="sm" className="w-full sm:w-auto" />
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {allPriced ? "Prices are checked automatically and can change at any time. " : "Prices change often, so check the store before you buy. "}
        {disclaimer}
      </p>
    </div>
  );
}
