import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";

export const metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

async function unsubscribe(fd: FormData) {
  "use server";
  const token = String(fd.get("token") ?? "");
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return;
  await db.newsletterSubscriber.updateMany({ where: { unsubscribeToken: token }, data: { status: "UNSUBSCRIBED" } });
  revalidatePath(`/unsubscribe/${token}`);
}

/** Unsubscribe requires a button press, so link scanners in mail clients cannot unsubscribe people by accident. */
export default async function UnsubscribePage({ params }: PageProps<"/unsubscribe/[token]">) {
  const { token } = await params;
  const sub = /^[A-Za-z0-9_-]{16,80}$/.test(token) ? await db.newsletterSubscriber.findUnique({ where: { unsubscribeToken: token }, select: { status: true } }) : null;
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">Newsletter</h1>
      {!sub ? (
        <p className="mt-3 text-muted-foreground">This unsubscribe link is not valid.</p>
      ) : sub.status !== "ACTIVE" ? (
        <p className="mt-3 text-muted-foreground">You are unsubscribed. You will not receive further emails.</p>
      ) : (
        <form action={unsubscribe} className="mt-6">
          <input type="hidden" name="token" value={token} />
          <button className="h-10 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground">Unsubscribe me</button>
        </form>
      )}
    </div>
  );
}
