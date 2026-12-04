"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminFetch } from "@/components/admin/csrf";

export function JobActions({ id, status }: { id: string; status: string }) {
  const adminFetch = useAdminFetch();
  const router = useRouter();
  const act = async (action: "retry" | "cancel") => {
    try {
      const r = await adminFetch<{ jobId?: string }>(`/api/admin/import/${id}`, { method: "POST", json: { action } });
      toast.success(action === "retry" ? "Job queued again" : "Job cancelled");
      router.push(r.jobId && r.jobId !== id ? `/admin/import-history/${r.jobId}` : `/admin/import-history/${id}`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      {["FAILED", "PARTIAL", "CANCELLED"].includes(status) ? (
        <Button variant="outline" onClick={() => act("retry")}>
          <RotateCw /> Retry
        </Button>
      ) : null}
      {status === "QUEUED" ? (
        <Button variant="ghost" onClick={() => act("cancel")}>
          Cancel
        </Button>
      ) : null}
    </>
  );
}
