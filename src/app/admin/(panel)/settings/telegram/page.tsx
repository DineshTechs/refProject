import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSettings, secretStatus } from "@/lib/settings";
import { BotForm } from "./bot-form";

export const metadata = { title: "Telegram Bot" };

const LINK = "font-medium text-primary underline underline-offset-2";

export default async function TelegramSettingsPage() {
  const me = await requireAdmin();
  if (me.role !== "OWNER") redirect("/admin?denied=1");
  const [{ botUsername }, token, admins] = await Promise.all([
    getSettings("telegram"),
    secretStatus("telegram", "botToken"),
    db.admin.findMany({ where: { isActive: true }, select: { id: true, name: true, telegramId: true, telegramName: true } }),
  ]);
  const linked = admins.filter((a) => a.telegramId);
  const connected = !!botUsername && token.configured;
  return (
    <>
      <PageHeader title="Telegram Bot" description="Control the site from a Telegram chat, and open the whole admin as a Telegram mini app." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Set up</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>
                In Telegram, open{" "}
                <a className={LINK} href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">
                  @BotFather
                </a>{" "}
                and send <code>/newbot</code>. Choose a name, then a username that ends in <code>bot</code>.
              </li>
              <li>Copy the token BotFather gives you, paste it here and save. The commands and the app button are set up for you.</li>
              <li>
                Open{" "}
                <Link className={LINK} href="/admin/account">
                  My Account
                </Link>
                , choose Connect Telegram and tap Start in the bot. Team members do the same with their own account.
              </li>
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{connected ? `Connected: @${botUsername}` : "Connect a bot"}</CardTitle>
            <CardDescription>Keep the token private. Anyone who has it can act as the bot; if it leaks, make a new one with /revoke in BotFather.</CardDescription>
          </CardHeader>
          <CardContent>
            <BotForm connected={connected} masked={token.masked} />
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Who can use it</CardTitle>
            <CardDescription>Only these admins. The bot allows each person what their account allows, and stops when you deactivate them on the Team page.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {linked.length ? (
              <ul className="space-y-1">
                {linked.map((a) => (
                  <li key={a.id}>
                    {a.name} <span className="text-muted-foreground">as {a.telegramName}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nobody is connected yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
