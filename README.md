# Relay: WhatsApp CRM SaaS for small businesses & agencies

A sellable, multi-tenant WhatsApp CRM built on the **official WhatsApp Business Cloud API** (Meta), with subscription billing through **Razorpay**, deployable to any VPS with **Docker**.

| Area | What's included |
|---|---|
| **Shared team inbox** | Real-time updates (server-sent events), assignment, open/pending/closed, internal notes, quick replies (type `/`), photos/video/documents both ways, delivery/read ticks, 24-hour window enforcement, STOP/START opt-out, including common wording such as "stop promotions". |
| **Contacts & pipeline** | Tags, deal value, CSV import and export, Kanban pipeline, follow-up reminders. |
| **Appointments** | Bookings with automatic WhatsApp reminders, optional messages to the customer when one is booked, moved or cancelled, and a warning when a team member is already busy. |
| **Broadcasts & templates** | Rich template editor (header, footer, buttons) with Meta submission and sync, broadcasts by tags, pipeline stage and recent activity with media headers, a test send to yourself, scheduling, live progress and cancel. Temporary failures are retried automatically; a results page shows who received, read, replied or failed, and can send again to the failed ones. Runs in a background queue. |
| **Automations** | Welcome message, keyword triggers (whole-word or exact), auto-tag, move stage, assign to a person or round-robin, away message outside business hours. |
| **Analytics** | Conversations, new contacts, median first-response time, waiting-for-reply count, messages per day, per-agent performance, pipeline value. |
| **SaaS** | Public landing page with pricing, sign-up with 14-day trial, plans with enforced limits, Razorpay subscriptions (checkout, renewals, failed-payment grace period, cancel), billing page with usage meters, email invites, email confirmation at sign-up, password change and reset, audit log, separate platform admin console (overview, accounts, users, payments, reports, activity log, system health, admin team), agency white-label. |
| **Production** | Postgres, Redis + BullMQ worker, Caddy auto-HTTPS, health checks, security headers, CSRF origin checks, rate limiting, encrypted WhatsApp tokens, webhook signature checks, nightly backup script, CI. |

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Prisma 7 (driver adapter `pg`) + PostgreSQL · Redis + BullMQ · Razorpay · Docker Compose + Caddy.

---

## Run it locally

You need Node 20.9+ and a Postgres database.

```bash
npm install
cp .env.example .env            # set AUTH_SECRET (openssl rand -hex 32)
npm run dev:db                  # local Postgres on :5433 with no Docker needed (keep it running), or use your own
npm run setup                   # applies migrations + loads demo data
npm run dev                     # http://localhost:3000
```

Demo logins (seeded, local only): `demo@example.com` / `demo1234` (agency owner on the Growth plan), `agent@example.com` / `demo1234` (agent), `owner@spicegarden.example` / `demo1234` (trial account). Platform admin, at `/admin/login`: `admin@example.com` / `demo1234`.

Without `REDIS_URL`, background jobs (webhooks, broadcasts, scheduled sends) run inside the web process, which is fine for development. In production the worker runs separately (`npm run worker`).

Redis also keeps the results of a few slow queries (dashboard, reports, tag lists) for 1 to 5 minutes, and every change to the data clears them. Without Redis, or if it stops answering, Relay reads the database instead. See `lib/cache.ts`.

### Sandbox mode
Until a workspace has WhatsApp credentials it runs in **sandbox mode**: outgoing messages are stored with simulated delivered/read receipts but not sent, and the inbox has a **Simulate message** button that pushes a fake customer message through the same pipeline as the real webhook.

---

## Selling it: plans & billing

Create and edit plans in the admin console under **Plans** (`/admin/plans`). You start with Starter ₹999, Growth ₹2,499 and Agency ₹6,999 a month, each plus 18% GST (untick GST on a plan if you aren't registered for it), and a 14-day trial. Relay creates the matching plans in Razorpay by itself. A new price applies to new subscriptions only; current subscribers keep theirs. New limits apply to everyone on the plan right away. Limits on workspaces, team members, contacts and monthly broadcast messages are enforced on the server. To take payments, sign in to the admin console and open **Billing settings** (`/admin/razorpay`). It holds one set of test (sandbox) keys and one set of live keys, stored encrypted. Fill in the test set first, in Razorpay's Test Mode:

1. Make sure Subscriptions is enabled on your Razorpay account. Then Settings → API Keys: copy the Key ID and Key secret.
2. Settings → Webhooks: add `https://YOUR_DOMAIN/api/webhooks/razorpay` with a secret (a different one for test and live) and these events: `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.cancelled`, `subscription.completed`.
3. **Save**. Relay checks the keys and creates every plan on sale in Razorpay, showing what customers will pay for each.
4. Pay with a Razorpay test card. On a production site only the owners listed under **Testers** can check out in test mode, because a test payment gives real access.
5. Repeat steps 1-3 in Razorpay's Live Mode for the live set, then click **Go live**. This ends any test subscriptions. If you switch back to test mode, existing live subscriptions keep renewing.

Test payments are marked and left out of revenue. Payments recorded before test mode existed count as live. The `RAZORPAY_*` environment variables still work for anything not saved in the console.

What happens: when a trial ends, sending is paused (incoming messages are still recorded) until the owner picks a plan. Failed renewals get a 5-day grace period while Razorpay retries. Cancelling keeps access until the period ends; after a failed payment it stops at once. Switching plans charges the new plan in full that day and cancels the old subscription, without a refund for unused days. The platform admin signs in separately at `/admin/login` (create one with `npm run admin:create -- you@yourcompany.com "Your Name"`) and gets an admin console: an overview with what needs attention; accounts with a page each (change plan or status, extend trials, grant paid days for bank transfers, suspend with a reason, rename, delete, internal notes, usage, workspaces, team logins and payments); all users (email a password link, sign out everywhere, turn a login off); payments; platform reports; a permanent activity log of admin actions; system health (database, Redis, storage, email, Razorpay and WhatsApp settings); and the admin team (invite or remove admins, change your password, sign out other sessions). Admin accounts can't open the customer app, and customer accounts never see the admin area.

**Agencies** can run each client in its own workspace with its own WhatsApp number, and on a white-label plan set their own brand name and colour (Settings → Account & branding).

---

## Go live with WhatsApp

A customer can connect a number in three ways. Nobody but you ever needs access to the server.

- **Their own Meta app**: Settings → WhatsApp Business connection shows each workspace its own Callback URL and Verify token. The customer pastes those into their Meta app, and enters that app's **App secret** in Relay, where it's stored encrypted. Relay subscribes the app to their WhatsApp account when they save. No server settings are needed.

The other two use one Meta app, yours, for every customer: incoming webhooks are checked against `WHATSAPP_APP_SECRET` and routed to the workspace whose Phone number ID matches.

- **Embedded Signup** (recommended once you're a Meta Tech Provider): customers click **Connect with Facebook** in Settings, follow Meta's popup, and Relay does the rest: it exchanges the one-time code for a business token, checks the number belongs to their WhatsApp account, subscribes your app to that account and registers the number with a random two-step PIN (stored encrypted). The number stays in the customer's own Meta business, and they add their own payment method in WhatsApp Manager.
- **By hand**: you add the number under your Meta business and give the customer the IDs and a token to paste in (Settings → *Enter the details by hand instead*).

### Once, for your deployment (only if customers use your Meta app)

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
5. **Webhook**: with the customer's own Meta app, they follow the steps under *Receive messages* in Settings. With yours, there's nothing to do per customer.
6. **Connect**: the workspace owner opens Settings → WhatsApp Business connection, pastes the Phone number ID, WhatsApp Business Account ID, display number and token, clicks **Save** (which also subscribes the app to their WhatsApp account), then **Test connection** (shows the business name, number and quality rating, and anything still missing). The workspace leaves sandbox mode.
7. **Templates**: create them with *Submit to Meta* ticked (or in WhatsApp Manager), then **Sync from Meta** for approval status. Conversations, broadcasts and reminders need an approved template; within 24 hours of the customer's last message free text is fine.
8. **Test**: message the number from your phone; it should appear in the inbox in seconds. Reply from Relay.

| Symptom | Check |
| --- | --- |
| Webhook won't verify | Verify token mismatch, or the site isn't reachable over HTTPS |
| Sending works, replies never arrive | **Test connection** in Settings says what's missing; also check that **messages** is subscribed in the Meta app |
| Webhooks rejected in production | Wrong App secret in Settings (own Meta app) or `WHATSAPP_APP_SECRET` (yours) |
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
