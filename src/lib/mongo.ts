import "server-only";

/** Helpers for raw MongoDB queries (Prisma `aggregateRaw` / `$runCommandRaw`). */

/** Extended-JSON date for raw filters. */
export const mDate = (d: Date) => ({ $date: d.toISOString() });

/** Escapes user text for use inside a MongoDB $regex. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reads an id (`_id`) from a raw document. */
export const rawId = (doc: unknown): string => {
  const id = (doc as { _id?: unknown })._id;
  if (typeof id === "string") return id;
  if (id && typeof id === "object" && "$oid" in id) return String((id as { $oid: string }).$oid);
  return String(id);
};

/** Converts a raw extended-JSON date ({ $date }) or Date/string to a Date. */
export const rawDate = (v: unknown): Date => {
  if (v instanceof Date) return v;
  if (v && typeof v === "object" && "$date" in v) {
    const d = (v as { $date: string | { $numberLong: string } }).$date;
    return new Date(typeof d === "string" ? d : Number(d.$numberLong));
  }
  return new Date(String(v));
};

/** Converts a raw number ({ $numberInt } / { $numberLong } / number) to a number. */
export const rawNum = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, string>;
    return Number(o.$numberInt ?? o.$numberLong ?? o.$numberDouble ?? 0);
  }
  return Number(v ?? 0);
};

export type RawDoc = Record<string, unknown>;
export const asDocs = (v: unknown): RawDoc[] => (Array.isArray(v) ? (v as RawDoc[]) : []);
