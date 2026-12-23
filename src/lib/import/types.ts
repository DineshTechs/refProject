/** What happened to one item of an import request (shared by the server and the progress table). */
export type ImportItem = {
  input: string;
  asin: string | null;
  result: "queued" | "refreshing" | "already-importing" | "exists" | "duplicate" | "invalid";
  jobId?: string;
  productId?: string;
  error?: string;
};
