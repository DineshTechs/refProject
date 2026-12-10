# Deployment guide

The app is a standard Next.js Node.js server plus MongoDB. It runs on any VPS, container platform or PaaS that can run `next start` (Node.js 20.9+). Serverless hosting works for the web app, but then you must run the worker separately (see below).

## 1. Requirements

- Node.js 20.9+ (22 LTS recommended)
- MongoDB 6+ as a replica set (the app uses transactions). MongoDB Atlas works out of the box, including the free tier. Under Atlas **Network Access**, allow your server's IP address.
- An HTTPS domain. Admin session cookies are `Secure` in production.

## 2. Environment

Copy `.env.example` and set at least:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | MongoDB connection string that includes the database name, e.g. `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/affiliate?retryWrites=true&w=majority`. Atlas uses TLS by default. |
| `NEXT_PUBLIC_SITE_URL` | `https://your-domain` (no trailing slash). Also set Website URL in admin settings. |
| `SESSION_SECRET` | 32+ random characters. |
| `ENCRYPTION_KEY` | 32 random bytes, base64. **Back it up.** Losing or changing it makes saved API keys unreadable. |
| `RUN_WORKER_IN_PROCESS` | `true` for a single server; `false` when you run `npm run worker` separately. |
| `TRUST_PROXY_HEADERS` | `true` only behind a proxy/CDN you control that sets `X-Forwarded-For`. |

Amazon, AI, SMTP and Google keys are best entered in the admin (encrypted in the database). Environment variables work as fallbacks.

## 3. Build and start

```bash
npm ci
npx prisma db push --skip-generate   # create or update collections and indexes
npm run db:seed                  # first deploy only (safe to re-run; keeps existing data)
npm run build
npm start                        # listens on PORT (default 3000)
```

The build does not need database access; pages read the database at request time.

### Shared hosting that cannot build (prebuilt `.next` in git)

Some shared hosts limit threads, and `next build` crashes there. The production build is therefore committed to git:

1. On your PC: `npm run build` (Webpack build, portable to Linux), then commit and push (`push-to-github.bat`).
2. On the server: stop the app in Setup Node.js App, then `git pull`, `npm ci` (also runs `prisma generate` for the server's platform), then start the app again.
   Don't skip `npm ci` (or at least `npx prisma generate`) after a pull that changed `prisma/schema.prisma`: the Prisma client lives in `node_modules`, not in git, and an old client makes pages that use new fields fail with "A server error occurred".

The site URL is read from the server's `.env` at run time, so the same build works for any domain. Never run `npm run build` on the server; it would overwrite the committed build.

On cPanel "Setup Node.js App" (LiteSpeed or Passenger), set the **Application startup file** to `server.js`, the mode to Production, and restart the app from that screen. The host passes its own port in `PORT`; running `npm start` by hand in a terminal is not reachable through the host's proxy and ends in a "Request Timeout" page. In MongoDB Atlas, Network Access must allow the server's outgoing IP. Open `/api/health` to check: it reports whether the app runs and whether the database answers.

**"Running Processes" limit (CloudLinux).** Every thread counts toward this limit. `server.js` caps the app's own thread pools (libuv, Prisma engine) so it stays at a few dozen threads instead of one per CPU core. In Setup Node.js App also add the environment variable `NODE_OPTIONS` = `--v8-pool-size=1`, which can only be set before Node starts. Start and stop the app only from that screen (never with `npm start` in the terminal, which leaves a second copy running), and stop the app before `npm ci` or other heavy terminal commands.

`server.js` also keeps only one copy of the app alive. Each copy writes its process id to `tmp/server.pid` when it starts serving; an older copy that sees a newer id there finishes its open requests and exits within about a minute, and a copy whose parent (Passenger or LiteSpeed) has gone away exits too. So restarts, `git pull` deploys and host restarts no longer leave old copies running. Set `SINGLE_INSTANCE=false` to turn this off. `server.js` also starts Next with the config saved in `.next/required-server-files.json` instead of loading `next.config.ts`; loading the `.ts` file starts Next's SWC compiler, which keeps one thread per CPU core (192 threads on the shared server). Rebuild after any change to `next.config.ts`, as before. Do not put `PassengerMaxPoolSize` or `PassengerMaxInstancesPerApp` in `.htaccess`: they are server-level settings and cause a 500 error there.

## 4. Background worker

The worker processes the import queue, refreshes Amazon data before it expires (offers hourly, item data within 24 hours), checks affiliate links hourly and deletes old click data according to the retention setting.

- **Single server**: leave `RUN_WORKER_IN_PROCESS=true`. The worker starts with the web server.
- **Several instances or serverless**: set `RUN_WORKER_IN_PROCESS=false` on the web app and run exactly one long-lived worker process:

  ```bash
  npm run worker
  ```

  Jobs are claimed with an atomic conditional update (only one worker can move a job from QUEUED to RUNNING), so more than one worker is safe, but one is enough.

No external cron is needed. Without a running worker, imports still start immediately after submission, but scheduled Amazon refreshes stop and expired Amazon data is hidden on the site (by design).

## 5. Process manager examples

**systemd** (`/etc/systemd/system/affiliate-web.service`; create a matching `affiliate-worker.service` with `ExecStart=/usr/bin/npm run worker` if you split them):

```ini
[Unit]
Description=Affiliate site
After=network.target

[Service]
WorkingDirectory=/srv/affiliate
EnvironmentFile=/srv/affiliate/.env
ExecStart=/usr/bin/npm start
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

**PM2**: `pm2 start npm --name web -- start` and, if split, `pm2 start npm --name worker -- run worker`.

Put Nginx, Caddy or your platform's load balancer in front for TLS. Forward `Host` and `X-Forwarded-For`, then set `TRUST_PROXY_HEADERS=true`.

## 6. After the first deploy

1. Create the owner account (`npm run admin:create`) if the seed did not.
2. Follow [ADMIN-SETUP.md](ADMIN-SETUP.md): Website URL, Amazon Creators API, AI provider, legal pages.
3. Check `https://your-domain/robots.txt` and `https://your-domain/sitemap.xml`.
4. Verify the site in Google Search Console and submit the sitemap once.

## 7. Backups and updates

- Back up MongoDB daily (Atlas cloud backups on paid tiers, or `mongodump` on a schedule; the free tier has no automatic backups). Store `ENCRYPTION_KEY` and `SESSION_SECRET` in your secret manager.
- To update: pull, `npm ci`, `npx prisma db push --skip-generate`, restart web and worker. (Build on your PC and commit `.next` first; see section 3.)
- Never run `prisma db push --force-reset` against production; it deletes all data. If `db push` warns about data loss, stop and review the schema change first.

## 8. Security checklist

- HTTPS only; admin cookies are httpOnly, `Secure` and SameSite=Lax.
- Secrets live only on the server: API keys are AES-256-GCM encrypted in the database and never sent to the browser.
- Admin APIs check the session and a CSRF token; server actions use Next.js origin checks; logins are rate-limited with temporary lockout.
- Amazon short links are resolved server-side. Every redirect hop must be https on port 443 to an allow-listed Amazon host (so IP addresses and internal hosts are never contacted), hops are limited with a short timeout, and the response body is never read.
- `robots.txt` blocks `/admin`, `/api/`, `/go/` and `/search`. Admin pages are also `noindex`.
- User-generated and AI text is rendered as Markdown without raw HTML.
- Security headers (CSP, frame, referrer and content-type policies) are set in `next.config.ts`; adjust the CSP if you add third-party scripts beyond GA4.
- Known advisory: `npm audit` reports a high-severity ReDoS in `effect`, a dependency of the Prisma CLI's config loader. It affects only the CLI (`prisma db push`, `prisma generate`), not request handling. Do not run `npm audit fix --force`; it changes Prisma to an incompatible version. Upgrade Prisma when a fixed release is available.

## 9. Troubleshooting

| Symptom | Check |
|---|---|
| `Invalid environment configuration` on start | The message names the missing or invalid variable. |
| Imports stay queued | Is a worker running? See the server log for `[worker]` lines. |
| Amazon test fails | Request log on the Amazon settings page; credential version and India marketplace; account eligibility in Associates Central. |
| Prices never show | Prices hide unless "Show prices" is on and the offer was fetched in the last hour; the worker must be running. |
| Saved keys show as unreadable | `ENCRYPTION_KEY` changed; re-enter the keys. |
