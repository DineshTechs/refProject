import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUS: Record<string, string> = {
  PUBLISHED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  DRAFT: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  REVIEW: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  ARCHIVED: "bg-zinc-200 text-zinc-600",
  COMPLETE: "bg-emerald-100 text-emerald-800",
  PARTIAL: "bg-amber-100 text-amber-800",
  PENDING: "bg-slate-100 text-slate-700",
  QUEUED: "bg-slate-100 text-slate-700",
  RUNNING: "bg-blue-100 text-blue-800",
  COMPLETED: "bg-emerald-100 text-emerald-800",
  NEEDS_YOU: "bg-amber-100 text-amber-800",
  FAILED: "bg-red-100 text-red-800",
  CANCELLED: "bg-zinc-200 text-zinc-600",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  MISSING_TAG: "bg-amber-100 text-amber-800",
  BROKEN: "bg-red-100 text-red-800",
  UNCHECKED: "bg-slate-100 text-slate-700",
};

export function StatusBadge({ value, className }: { value: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("border-transparent font-medium", STATUS[value] ?? "", className)}>
      {value.replace(/_/g, " ").toLowerCase()}
    </Badge>
  );
}

export function ScoreBadge({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="text-xs text-muted-foreground">—</span>;
  const cls = score >= 80 ? "bg-emerald-100 text-emerald-800" : score >= 50 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800";
  return (
    <Badge variant="outline" className={cn("border-transparent tabular-nums", cls)}>
      {score}
    </Badge>
  );
}
