import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/auth/session";
import { emailOtpEnabled } from "@/lib/auth/login-challenge";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { relativeTime } from "@/lib/format";
import { TelegramCard } from "./telegram-card";
import { ChangePasswordForm, SignOutDeviceButton, SignOutOthersButton } from "./account-tools";

export const metadata = { title: "My account" };

/** A short, readable device name from a user-agent string. */
function deviceName(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export default async function AccountPage() {
  const me = await requireAdmin();
  const [sessions, otp, telegram, linked] = await Promise.all([
    db.session.findMany({
      where: { adminId: me.id, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, ipAddress: true, userAgent: true },
    }),
    emailOtpEnabled(),
    getSettings("telegram"),
    db.admin.findUniqueOrThrow({ where: { id: me.id }, select: { telegramId: true, telegramName: true } }),
  ]);
  return (
    <>
      <PageHeader title="My account" description={`Signed in as ${me.email}.`} />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sign-in security</CardTitle>
            <CardDescription>
              {otp
                ? "On: after your password, a 6-digit code is emailed to you before you can sign in."
                : "Off: sign-in asks only for your password. Set up SMTP in Website Settings to turn on emailed sign-in codes."}
            </CardDescription>
          </CardHeader>
        </Card>
        <TelegramCard
          connectedAs={linked.telegramId ? (linked.telegramName ?? "Connected") : null}
          botUsername={telegram.botUsername}
          isOwner={me.role === "OWNER"}
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Change password</CardTitle>
            <CardDescription>You&apos;ll stay signed in here; every other device is signed out, Telegram is disconnected, and you get an email about the change.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm email={me.email} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="space-y-1.5">
              <CardTitle className="text-base">Signed-in devices</CardTitle>
              <CardDescription>If you see a device you don&apos;t recognise, sign it out and change your password.</CardDescription>
            </div>
            <SignOutOthersButton disabled={sessions.length < 2} />
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead>IP address</TableHead>
                  <TableHead>Signed in</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      {deviceName(s.userAgent)}
                      {s.id === me.sessionId ? <Badge variant="secondary" className="ml-2">This device</Badge> : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{s.ipAddress ?? "Not recorded"}</TableCell>
                    <TableCell className="text-muted-foreground">{relativeTime(s.createdAt)}</TableCell>
                    <TableCell className="text-right">{s.id === me.sessionId ? null : <SignOutDeviceButton id={s.id} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
