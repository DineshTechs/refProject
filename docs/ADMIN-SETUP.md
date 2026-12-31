# Admin setup

Do these steps once after the first deploy (or locally after `npm run db:seed`). Everything is under `/admin`.

## 1. First admin account

Either set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before `npm run db:seed` (only used when no admin exists yet), or run:

```powershell
npm run admin:create -- --email you@example.com --name "Your Name" --role OWNER
```

The password is read from `ADMIN_PASSWORD` or asked for in the terminal (12+ characters, letters and numbers). Running the command again for the same email resets the password.

Roles:

| Role | Can do |
|---|---|
| Owner, Admin | Everything, including Amazon, AI and website settings, link checks and deletions |
| Editor | Import, edit and publish content; cannot change settings or delete pages |

Logins are rate-limited and accounts lock briefly after repeated failures.

## 2. Website settings (Admin > Website Settings)

- **General**: site name, tagline, **Website URL** (your public `https://` domain; used for canonicals and sitemaps), organization name, logo, contact email, default language.
- **SEO defaults**: title template (`%s | {site}`), default meta description and share image, products per sitemap file, and a site-wide noindex switch for staging.
- **Publishing**: whether imports default to Draft or Publish, whether incomplete products may be published, and a minimum SEO score for publishing.
- **Compliance**: the Amazon Associate statement (keep the required wording), affiliate disclosure, independence statement, price disclaimer, cookie banner, and click-data retention.
- **Homepage** and **Menus**: section order and visibility, header and footer links.
- **Google & email**: GA4, Search Console verification, Search Console reporting and SMTP (see below).

## 3. Amazon Creators API (Admin > Stores > Amazon)

Prices come only from the official Creators API. The platform never scrapes prices and does not use the retired PA-API 5.0.

1. Sign in to **Amazon Associates Central for India** (affiliate-program.amazon.in).
2. Open the **Creators API** section under Tools and create credentials. Note the **Credential ID**, **Credential Secret** and **version** (India uses the EU region). Amazon may require your Associates account to meet its eligibility rules before the API returns data.
3. In the admin, enter the Credential ID, version, Secret and your **tracking id** (for example `yourtag-21`). The secret is stored encrypted and is never shown again.
4. Click **Test connection**. Optionally enter a known ASIN to test a real item lookup.
5. Choose whether to show prices. Prices are shown only when fetched within the last hour, with the fetch time in IST and Amazon's disclaimer; otherwise the price is hidden.

Without Creators API access you can still import products with **manual facts** on the import screen. Those products are marked incomplete, show no price, and cannot auto-publish.

The request log on the same page shows every API call (status, duration, error) for troubleshooting.

## 3b. Flipkart (Admin > Stores > Flipkart)

Optional second store. Join the Flipkart Affiliate Program, then copy your
affiliate tracking ID and API token from affiliate.flipkart.com (Tools → API
Token) into Flipkart Settings and run the connection test with any product id
(the `pid=` part of a Flipkart link).

On a product, open the Affiliate links tab and paste the Flipkart page for the
same product into **Flipkart link**, then save. Your affid is added if the
link has none. The product page then shows a "Compare prices before you buy"
box with Amazon and Flipkart side by side:

- Flipkart prices come from the Flipkart Affiliate API, are refreshed by the
  worker and shown with the time they were checked.
- Amazon prices appear only once the Amazon Creators API is connected (Amazon
  allows only API prices). Until then the Amazon row shows a Check Price button.
- "Lower price" is marked only when every store shown has a fresh price.

## 3c. Cuelinks (Admin > Stores > Cuelinks)

For stores where you have no affiliate ID of your own yet. Enter your Cuelinks
channel ID; Flipkart and Myntra clicks then go through Cuelinks. Links are
stored as the plain store page and wrapped when a visitor clicks, so turning
Cuelinks off for a store switches all its links back at once: Flipkart to your
affid, Myntra to your own link parameters if you have any.

"Use Cuelinks" switches it off for every store and keeps your ID. The sub ID
setting chooses what Cuelinks shows next to each sale.

## 3d. Myntra (Admin > Stores > Myntra)

Choose whether Myntra buttons show always, only when they earn, or never, enter
your own Myntra link parameters if you have any, edit the affiliate statement,
and test whether your server can read a Myntra page.

Myntra products are added like the others: paste the product link on Import,
Bulk Import, Quick actions or the Telegram bot, or paste it in the **Myntra
link** field of an existing product. Myntra has no product API, so its details
are read from the product page and no Myntra price is shown.

Myntra is also a store in the AI Bulk Scraper, Autopilot, automatic guides and
the Telegram bot's product search. Autopilot and guides ask it only for fashion,
beauty and home textiles. Myntra usually refuses servers; then paste its page
once, as with the other stores.

## 4. AI provider (Admin > AI > AI Settings)

1. Choose **OpenAI** or **OpenAI-compatible** (any provider with the OpenAI chat API; enter its base URL).
2. Enter the API key (stored encrypted) and model name.
3. Set the writing style, default language (English or Hindi), length and temperature.
4. Click **Test AI provider**.

The AI only receives verified product facts. Every output is filtered before you see it, and imported content is saved as a draft for review unless the product is complete and auto-publish is on. Usage (jobs and tokens for the last 30 days) is shown on the same page.

## 5. Legal pages (Admin > Pages)

The seed publishes starter About, Affiliate Disclosure, Privacy Policy (including cookies) and Terms & Conditions pages. **Review and edit them for your business** before launch. They are linked from the footer.

## 6. Google

- **Search Console verification**: paste the `content` value of the `google-site-verification` meta tag in Website Settings > Google & email. Then submit `https://your-domain/sitemap.xml` once in Search Console. Google re-reads it on its own schedule; the platform never resubmits URLs and does not use the Indexing API.
- **Search Console reporting** (optional, read-only): in Google Cloud create a service account, enable the *Google Search Console API*, download a JSON key, and add the service account's email as a user on your Search Console property. Enter the property (`sc-domain:example.in` or `https://example.in/`) and paste the JSON key. Clicks, impressions and top queries then appear in SEO Manager > Search Console.
- **GA4** (optional): enter the Measurement ID (`G-…`). GA4 loads only after a visitor accepts analytics cookies. The built-in analytics work without it and without cookies.

## 7. Email notifications (optional)

Enter SMTP host, port, username, password, From address and the address to notify, save, then click **Send test email**. Contact-form messages are always stored in Admin > Inbox; with SMTP set you also get an email.

## 8. Importing your first product

Admin > Add Products > Import Product: paste an Amazon.in URL, short link (`amzn.to`, `amzn.in`, `a.co`), affiliate link or ASIN, choose Draft or Publish, and import. The job page shows each stage. Review the generated content in the product editor before publishing.

## 9. Telegram bot and mini app (optional, owner only)

1. In Telegram, open @BotFather, send `/newbot` and copy the token.
2. Admin > Telegram Bot: paste the token and click **Save and connect**. This sets the webhook (`/api/telegram/webhook`), the commands and the **Open app** button. The site address in Website Settings must be the public `https://` one; save the token again if the address changes.
3. Admin > My Account > **Connect Telegram**, then tap Start in the bot. Each team member connects their own account and gets their own permissions.

The same page can choose the button next to the message box (**Open app** or the command **Menu**), rename the bot and set its profile picture to the site's favicon (Website Settings > General > Favicon URL; use a square image of 512 pixels or more).

**Daily summary** on the same page sends one message a day about the last 24 hours. It is on by default, at 8:00 pm India time, to connected owners. The time can be changed, and it can also go to connected team members, who see only what their permissions allow. If the site was not running at that time, the summary is sent when it is back within 3 hours; after that, it is skipped until the next day.

In the chat: send or share a product link to add it, type words to search products, or use the menu (find products, publish, SEO fixes, AI rewrite, stats, imports, inbox). **Open app** shows Quick Controls and every admin section. The app works in the phone and desktop Telegram apps, not in Telegram Web, because the admin refuses to be shown inside another website.

A connected Telegram account can open the admin without the password or emailed code. Changing or resetting the password disconnects it.
