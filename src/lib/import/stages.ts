export const IMPORT_STAGES = [
  ["validate", "URL validation"],
  ["asin", "ASIN extraction"],
  ["duplicate", "Duplicate check"],
  ["api", "Amazon API retrieval"],
  ["data", "Data validation"],
  ["ai", "AI content generation"],
  ["seo", "SEO generation"],
  ["links", "Internal linking"],
  ["seoCheck", "SEO validation"],
  ["publish", "Draft creation / publishing"],
] as const;

export type StageKey = (typeof IMPORT_STAGES)[number][0];
export type StageStatus = "pending" | "running" | "done" | "skipped" | "warning" | "failed";
export type StageState = { key: StageKey; label: string; status: StageStatus; message?: string; at?: string };

export function initialStages(): StageState[] {
  return IMPORT_STAGES.map(([key, label]) => ({ key, label, status: "pending" }));
}
