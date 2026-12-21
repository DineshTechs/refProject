import Link from "next/link";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { Pager } from "@/components/admin/pager";
import { StatusBadge } from "@/components/admin/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import type { JobStatus } from "@prisma/client";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Import History" };
const STATUSES: JobStatus[] = ["QUEUED", "RUNNING", "COMPLETED", "PARTIAL", "FAILED", "CANCELLED"];

export default async function ImportHistoryPage({ searchParams }: PageProps<"/admin/import-history">) {
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const admin = await requirePermissionPage("products");
  // Without the "everyone's imports" permission, people see only their own imports (the pasted links carry affiliate tags).
  const where = { ...(status ? { status } : {}), ...(admin.permissions.includes("imports.all") ? {} : { createdById: admin.id }) };
  const [total, jobs] = await Promise.all([
    db.importJob.count({ where }),
    db.importJob.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 30,
      take: 30,
      include: { product: { select: { id: true, title: true } }, createdBy: { select: { name: true } } },
    }),
  ]);
  return (
    <>
      <PageHeader title="Import History" description={`${total} job(s)`} />
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <Link href="/admin/import-history" className={!status ? "font-semibold underline" : "underline-offset-4 hover:underline"}>
          All
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/import-history?status=${s}`} className={status === s ? "font-semibold underline" : "underline-offset-4 hover:underline"}>
            {s.toLowerCase()}
          </Link>
        ))}
      </div>
      {jobs.length === 0 ? (
        <EmptyState title="No import jobs" />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Input</TableHead>
                <TableHead>ASIN</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((j) => (
                <TableRow key={j.id}>
                  <TableCell className="whitespace-nowrap text-xs">
                    <Link href={`/admin/import-history/${j.id}`} className="hover:underline">
                      {formatDateTime(j.createdAt)}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-xs truncate text-xs" title={j.input}>
                    {j.input}
                  </TableCell>
                  <TableCell>{j.asin ?? "—"}</TableCell>
                  <TableCell>
                    <StatusBadge value={j.status} />
                    {j.error ? <div className="max-w-xs truncate text-xs text-red-600" title={j.error}>{j.error}</div> : null}
                  </TableCell>
                  <TableCell className="max-w-xs truncate">
                    {j.product ? (
                      <Link href={`/admin/products/${j.product.id}`} className="hover:underline">
                        {j.product.title}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-xs">{j.createdBy?.name ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Pager page={page} pageCount={Math.ceil(total / 30)} basePath="/admin/import-history" params={{ status }} />
    </>
  );
}
