import { ExternalLink, Info } from "lucide-react";
import { formatPriceTimestamp } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Outbound Amazon button. It points at /go/<linkId>, which records the click
 * and then redirects (302) to the stored affiliate URL exactly as saved. The
 * button is a plain, visible link: no auto-clicks, no hidden links.
 */
export function BuyButton({
  linkId,
  placement,
  storeLabel = "Amazon.in",
  className,
  size = "lg",
}: {
  linkId: string;
  placement: string;
  storeLabel?: string;
  className?: string;
  size?: "lg" | "sm";
}) {
  return (
    <a
      href={`/go/${linkId}?pl=${encodeURIComponent(placement)}`}
      target="_blank"
      rel="sponsored nofollow noopener"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--buy)] font-semibold text-black shadow-sm transition hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        size === "lg" ? "h-12 px-6 text-base" : "h-9 px-4 text-sm",
        className,
      )}
    >
      Check Price on {storeLabel} <ExternalLink className="size-4" aria-hidden />
    </a>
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
