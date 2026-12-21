# Relay: WhatsApp CRM SaaS for small businesses & agencies

A sellable, multi-tenant WhatsApp CRM built on the **official WhatsApp Business Cloud API** (Meta), with subscription billing through **Razorpay**, deployable to any VPS with **Docker**.

| Area | What's included |
|---|---|
| **Shared team inbox** | Real-time updates (server-sent events), assignment, open/pending/closed, internal notes, quick replies (type `/`), photos/video/documents both ways, delivery/read ticks, 24-hour window enforcement, STOP/START opt-out. |
| **Contacts & pipeline** | Tags, deal value, CSV import and export, Kanban pipeline, follow-up reminders. |
| **Broadcasts & templates** | Rich template editor (header, footer, buttons) with Meta submission and sync, broadcasts to tagged audiences with media headers, scheduling, live progress and cancel. Runs in a background queue. |
| **Automations** | Welcome message, keyword triggers (whole-word or exact), auto-tag, move stage, assign to a person or round-robin, away message outside business hours. |
| **Analytics** | Conversations, new contacts, median first-response time, waiting-for-reply count, messages per day, per-agent performance, pipeline value. |
| **SaaS** | Public landing page with pricing, sign-up with 14-day trial, plans with enforced limits, Razorpay subscriptions (checkout, renewals, failed-payment grace period, cancel), billing page with usage meters, email invites, password reset, audit log, separate platform admin console (overview, accounts, users, payments, reports, activity log, system health, admin team), agency white-label. |
| **Production** | Postgres, Redis + BullMQ worker, Caddy auto-HTTPS, health checks, security headers, CSRF origin checks, rate limiting, encrypted WhatsApp tokens, webhook signature checks, nightly backup script, CI. |

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Prisma 7 (driver adapter `pg`) + PostgreSQL · Redis + BullMQ · Razorpay · Docker Compose + Caddy.

---

## Run it locally

You need Node 20.9+ and a Postgres database.

```bash
npm install
cp .env.example .env            # set AUTH_SECRET (openssl rand -hex 32) and WHATSAPP_VERIFY_TOKEN
npm run dev:db                  # local Postgres on :5433 with no Docker needed (keep it running), or use your own
npm run setup                   # applies migrations + loads demo data
npm run dev                     # http://localhost:3000
```

Demo logins (seeded, local only): `demo@example.com` / `demo1234` (agency owner on the Growth plan), `agent@example.com` / `demo1234` (agent), `owner@spicegarden.example` / `demo1234` (trial account). Platform admin, at `/admin/login`: `admin@example.com` / `demo1234`.

Without `REDIS_URL`, background jobs (webhooks, broadcasts, scheduled sends) run inside the web process, which is fine for development. In production the worker runs separately (`npm run worker`).

### Sandbox mode
Until a workspace has WhatsApp credentials it runs in **sandbox mode**: outgoing messages are stored with simulated delivered/read receipts but not sent, and the inbox has a **Simulate message** button that pushes a fake customer message through the same pipeline as the real webhook.

---

## Selling it: plans & billing

Plans live in [lib/plans.ts](lib/plans.ts) (Starter ₹999, Growth ₹2,499, Agency ₹6,999 a month; 14-day trial). Limits on workspaces, team members, contacts and monthly broadcast messages are enforced on the server. To take payments:

1. In the Razorpay Dashboard → Subscriptions → **Plans**, create one monthly plan per paid tier with the same prices, and copy their `plan_…` ids into `RAZORPAY_PLAN_STARTER/GROWTH/AGENCY`.
2. Settings → API Keys: set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. Settings → Webhooks: add `https://YOUR_DOMAIN/api/webhooks/razorpay` with a secret (`RAZORPAY_WEBHOOK_SECRET`) and these events: `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.cancelled`, `subscription.completed`.

What happens: when a trial ends, sending is paused (incoming messages are still recorded) until the owner picks a plan. Failed renewals get a 5-day grace period while Razorpay retries. Cancelling keeps access until the period ends. The platform admin signs in separately at `/admin/login` (create one with `npm run admin:create -- you@yourcompany.com "Your Name"`) and gets an admin console: an overview with what needs attention; accounts with a page each (change plan or status, extend trials, grant paid days for bank transfers, suspend with a reason, rename, delete, internal notes, usage, workspaces, team logins and payments); all users (email a password link, sign out everywhere, turn a login off); payments; platform reports; a permanent activity log of admin actions; system health (database, Redis, storage, email, Razorpay and WhatsApp settings); and the admin team (invite or remove admins, change your password, sign out other sessions). Admin accounts can't open the customer app, and customer accounts never see the admin area.

**Agencies** can run each client in its own workspace with its own WhatsApp number, and on the Agency plan set their own brand name and colour (Settings → Account & branding).

---

## Go live with WhatsApp

Relay uses one Meta app, yours, for every customer: incoming webhooks are checked against one `WHATSAPP_APP_SECRET` and routed to the workspace whose Phone number ID matches. Every customer number must belong to a WhatsApp Business Account subscribed to your app. There are two ways to get there:

- **Embedded Signup** (recommended once you're a Meta Tech Provider): customers click **Connect with Facebook** in Settings, follow Meta's popup, and Relay does the rest: it exchanges the one-time code for a business token, checks the number belongs to their WhatsApp account, subscribes your app to that account and registers the number with a random two-step PIN (stored encrypted). The number stays in the customer's own Meta business, and they add their own payment method in WhatsApp Manager.
- **By hand**: you add the number under your Meta business and give the customer the IDs and a token to paste in (Settings → *Enter the details by hand instead*).

### Once, for your deployment

1. **Business portfolio**: at [business.facebook.com](https://business.facebook.com) create or pick your portfolio and start **Business verification** (Security Centre). Unverified, a new number can message about 250 customers a day.
2. **Meta app**: at [developers.facebook.com](https://developers.facebook.com) create a *Business* app linked to the portfolio and add the **WhatsApp** product.
3. **Server settings**: in `.env` set `WHATSAPP_VERIFY_TOKEN` (any long random text), `WHATSAPP_APP_SECRET` (App settings → Basic → App secret) and, optionally, `ENCRYPTION_KEY` (32+ characters; set it now and never change it once numbers are connected). Restart.
4. **Webhook**: Meta app → WhatsApp → Configuration → Webhook → Edit:
   - Callback URL: `https://YOUR_DOMAIN/api/webhooks/whatsapp`
   - Verify token: your `WHATSAPP_VERIFY_TOKEN`
   - **Verify and save**, then subscribe to the **messages** field. Unsigned webhooks are rejected in production.
5. **Permanent token**: Business settings → Users → System users → Add (Admin). **Assign assets**: the app and the WhatsApp account(s), full control. **Generate token** for your app, expiry *Never*, with `whatsapp_business_messaging` and `whatsapp_business_management`. Meta shows it once. A token reaches every WhatsApp account assigned to its system user, so if customers will see the token, use a system user per customer, assigned only that customer's account.
6. **Go live**: switch the app from Development to **Live** (needs a privacy policy URL).
7. **Check**: Admin console → System health shows the WhatsApp webhook as OK.

### Turn on Embedded Signup

1. **Become a Tech Provider**: in the Meta app dashboard, complete the Tech Provider onboarding (Business verification and App Review are part of it). Until then, only the app's admins, developers and testers can use the popup.
2. **Permissions**: App Review → request **Advanced Access** for `whatsapp_business_management` and `whatsapp_business_messaging`.
3. **Facebook Login for Business** → Settings → Client OAuth settings: turn on Client OAuth login, Web OAuth login, Enforce HTTPS, Embedded Browser OAuth Login, Strict Mode for redirect URIs and Login with the JavaScript SDK. Add your domain (`YOUR_DOMAIN`) to **Allowed domains** and `https://YOUR_DOMAIN/` to **Valid OAuth redirect URIs**. HTTPS only.
4. **Configuration**: Facebook Login for Business → Configurations → create one from the **WhatsApp Embedded Signup** template (or the *WhatsApp Embedded Signup* login variation). Where it asks for a token expiry, choose *Never* if offered. Copy the **configuration ID**.
5. **Webhook fields**: besides **messages**, subscribe to **account_update** (Meta lists it as a prerequisite).
6. **Server**: set `META_APP_ID`, `WHATSAPP_SIGNUP_CONFIG_ID` and `WHATSAPP_APP_SECRET` in `.env` and restart. System health shows *WhatsApp Embedded Signup: On*, and customers see **Connect with Facebook** in Settings.

Meta limits new customer onboardings to 10 WhatsApp accounts per rolling 7 days at first (200 after verification), and the code from the popup expires after 5 minutes. If Meta refuses to register a number that's already registered with its own two-step PIN, the connection is still saved and the customer is told to sort out the PIN in WhatsApp Manager.

### For each customer number (by hand)

1. **Free the number**: it must receive an SMS or call, and must not be on the WhatsApp or WhatsApp Business phone app (delete that account in the app first).
2. **Add it**: WhatsApp Manager (or the app's WhatsApp → API Setup) → **Add phone number**: display name matching the business (Meta reviews it), category, number, verification code.
3. **Payment method**: WhatsApp Manager → Payment settings. Meta charges for template conversations; replies within 24 hours of a customer's message are free.
4. **Copy** the **Phone number ID** and **WhatsApp Business Account ID** from API Setup.
5. **Subscribe the WhatsApp Business Account to your app** (once per account; Meta does it for the test number only, and Relay doesn't do it for you). Without this, sending works but replies never arrive:
   ```
   curl -X POST "https://graph.facebook.com/v23.0/WABA_ID/subscribed_apps" -H "Authorization: Bearer YOUR_TOKEN"
   ```
   `{"success":true}` means done.
6. **Connect**: the workspace owner opens Settings → WhatsApp Business connection, pastes the Phone number ID, WhatsApp Business Account ID, display number and token, clicks **Save**, then **Test connection** (shows the business name, number and quality rating). The workspace leaves sandbox mode.
7. **Templates**: create them with *Submit to Meta* ticked (or in WhatsApp Manager), then **Sync from Meta** for approval status. Conversations, broadcasts and reminders need an approved template; within 24 hours of the customer's last message free text is fine.
8. **Test**: message the number from your phone; it should appear in the inbox in seconds. Reply from Relay.

| Symptom | Check |
| --- | --- |
| Webhook won't verify | Verify token mismatch, or the site isn't reachable over HTTPS |
| Sending works, replies never arrive | Step 5 (`subscribed_apps`) not done, or **messages** not subscribed |
| Webhooks rejected in production | Wrong `WHATSAPP_APP_SECRET` |
| Token expired | The temporary 24-hour token was used; use the system user token |
| Template send fails | Not approved yet; **Sync from Meta** |
| Re-engagement error | Over 24 hours since the customer's last message; send a template |

---

## Deploy

Two ways, same code:

- **[DEPLOY.md](DEPLOY.md)**: a VPS with Docker, your domain, `docker compose up -d --build`, and Caddy handles HTTPS. Cheapest to run.
- **[VERCEL.md](VERCEL.md)**: Vercel with Neon Postgres, Vercel Blob and Upstash Redis. Nothing to maintain; runs on the free Hobby plan for trying it out, Pro for commercial use.

## Develop

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run worker` | Background worker (needs `REDIS_URL`) |
| `npm run dev:db` | Local Postgres without Docker |
| `npm run db:migrate` | Create a migration after editing `prisma/schema.prisma`, then run `npm run db:generate` (Prisma 7 no longer regenerates the client automatically) |
| `npm run db:seed` | Load the demo data (`prisma/seed.ts`) |
| `npm test` | Unit tests (Node's built-in runner) |
| `npm run typecheck` | TypeScript check |

Project layout: `app/` pages and API routes · `components/` UI · `lib/` business logic (messaging, billing, plans, queue, auth) · `worker/` queue worker · `prisma/` schema, migrations, seed (CLI settings in `prisma.config.ts`; the generated client goes to `lib/generated/`, not committed) · `tests/` unit tests.
