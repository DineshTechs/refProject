import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Prisma client for MongoDB.
 *
 * On MongoDB, Prisma does not store optional fields that were not given, and a
 * `where: { field: null }` filter does not match such "unset" fields. The app
 * relies on null filters (unpublished, uncategorised, never checked…), so this
 * extension writes an explicit null for every optional scalar field that a
 * create leaves out, including nested creates. Data then behaves like SQL NULL.
 */

type Field = (typeof Prisma.dmmf.datamodel.models)[number]["fields"][number];
const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));


function optionalScalars(model: string): Field[] {
  return (models.get(model)?.fields ?? []).filter(
    (f) => (f.kind === "scalar" || f.kind === "enum") && !f.isRequired && !f.isList && !f.isId,
  );
}

type Data = Record<string, unknown>;

/**
 * Fills absent optional scalars with null, recursing into nested creates.
 * Foreign-key scalars are only filled in "unchecked" inputs (no relation objects
 * given), because Prisma rejects a mix of FK scalars and relation objects.
 * `skip` holds the FK fields that point back to the parent of a nested create.
 */
export function withNulls(model: string, data: unknown, skip: ReadonlySet<string> = new Set()): unknown {
  if (Array.isArray(data)) return data.map((d) => withNulls(model, d, skip));
  if (!data || typeof data !== "object") return data;
  const out: Data = { ...(data as Data) };
  const def = models.get(model);
  if (!def) return out;
  const fkFields = new Set(def.fields.flatMap((f) => (f.kind === "object" ? (f.relationFromFields ?? []) : [])));
  const checked = def.fields.some((f) => f.kind === "object" && (f.relationFromFields?.length ?? 0) > 0 && f.name in out);
  for (const f of optionalScalars(model)) {
    if (f.name in out || skip.has(f.name)) continue;
    if (fkFields.has(f.name) && checked) continue;
    out[f.name] = null;
  }
  for (const f of def.fields) {
    if (f.kind !== "object" || !(f.name in out)) continue;
    const rel = out[f.name] as Data | undefined;
    if (!rel || typeof rel !== "object") continue;
    // FK fields on the child that point back to this parent are set by Prisma.
    const back = models.get(f.type)?.fields.find((x) => x.kind === "object" && x.relationName === f.relationName && x !== f);
    const childSkip = new Set(back?.relationFromFields ?? []);
    const fix = (d: unknown) => withNulls(f.type, d, childSkip);
    const next: Data = { ...rel };
    if ("create" in next) next.create = fix(next.create);
    if (next.createMany && typeof next.createMany === "object") {
      const cm = next.createMany as Data;
      next.createMany = { ...cm, data: fix(cm.data) };
    }
    if ("connectOrCreate" in next) {
      const coc = next.connectOrCreate;
      const one = (c: Data) => ({ ...c, create: fix(c.create) });
      next.connectOrCreate = Array.isArray(coc) ? coc.map(one) : one(coc as Data);
    }
    if ("upsert" in next) {
      const up = next.upsert;
      const one = (u: Data) => ({ ...u, create: fix(u.create) });
      next.upsert = Array.isArray(up) ? up.map(one) : one(up as Data);
    }
    out[f.name] = next;
  }
  return out;
}

export function createClient() {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  return base.$extends({
    name: "explicit-nulls",
    query: {
      $allModels: {
        async create({ model, args, query }) {
          args.data = withNulls(model, args.data) as typeof args.data;
          return query(args);
        },
        async createMany({ model, args, query }) {
          args.data = withNulls(model, args.data) as typeof args.data;
          return query(args);
        },
        async upsert({ model, args, query }) {
          args.create = withNulls(model, args.create) as typeof args.create;
          return query(args);
        },
      },
    },
  });
}

