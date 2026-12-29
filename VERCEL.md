# Deploying to Vercel

Relay runs on Vercel as well as on a VPS with Docker ([DEPLOY.md](DEPLOY.md)). The code is the same; it notices it's on Vercel and works like this:

| | Docker (VPS) | Vercel |
| --- | --- | --- |
| Photos, voice notes, documents | `uploads` folder on the server | **Vercel Blob**, private. Browsers upload straight to it (up to 16 MB) |
| Reminders, morning summaries, scheduled broadcasts | Worker checks every 30 seconds | `/api/cron`, called every 5 minutes by GitHub Actions (Hobby plan) or every minute by Vercel Cron (Pro) |
| Incoming WhatsApp messages | Queued, then handled by the worker | Handled before Relay answers Meta; if that fails, Meta sends it again |
| Broadcasts | Worker sends them in one go | Sent in runs of up to 4 minutes (about 9,000 messages); the next scheduler run carries on where it stopped |
| Live inbox updates | Redis | **Redis** (Upstash). Each connection is renewed every 5 minutes, without the user noticing |
| Database | Postgres container | **Neon** Postgres |

## What you need

- **A Vercel account.** Relay deploys on the free Hobby plan as it is (see *The scheduler* below). Hobby is for non-commercial use only, so move to **Pro** before you charge customers.
- The code in a **GitHub** repository (easiest), or the Vercel command-line tool.
- About 30 minutes.

Prices change, so check Vercel's, Neon's and Upstash's pricing pages before you start.

## 1. Create the project

1. Push the code to a private GitHub repository. `.gitignore` already keeps out `.env`, `uploads` and the local database.
2. In Vercel: **Add New → Project**, pick the repository, and import it. Vercel recognises Next.js. `vercel.json` sets the build command (`scripts/vercel-build.mjs`: it checks the settings, applies database changes, then builds) and a daily cron job.
3. The first deploy fails with "Relay can't be built yet" and a list of what's missing. That's expected: the next two steps add them.

## 2. Add the storage

All three are under the project's **Storage** tab. Connect each one to the project for **Production** and **Preview**.

1. **Postgres:** create a **Neon** database. It sets `DATABASE_URL` or `POSTGRES_URL` (pooled, used by the app) and `DATABASE_URL_UNPOOLED` (direct, used for migrations). Relay accepts either name, so you don't need to copy anything.
2. **Blob:** create a **Blob** store. It sets `BLOB_READ_WRITE_TOKEN`. Relay stores every file as private and only serves it to members of the workspace it belongs to.
3. **Redis:** create an **Upstash Redis** database. Then, in **Settings → Environment Variables**, set `REDIS_URL` to its `rediss://…` address (Upstash shows it as the Redis or TCP connection string), if the integration hasn't already added a variable with that exact name.

## 3. Add the settings

In **Settings → Environment Variables**, add these for Production (and Preview if you use preview deployments). `.env.example` explains each one.

| Variable | Value |
| --- | --- |
| `AUTH_SECRET` | 32+ random characters |
| `ENCRYPTION_KEY` | 32+ random characters, different from `AUTH_SECRET`. Never change it once customers have connected WhatsApp or you have saved Razorpay keys |
| `CRON_SECRET` | 16+ random characters. The scheduler sends it to `/api/cron`; nobody else can trigger it |
| `APP_URL` | `https://your-domain` (leave it out until you add a domain; Relay then uses the `*.vercel.app` address) |
| `SMTP_URL`, `EMAIL_FROM` | Your email provider |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `GRAPH_API_VERSION` | Only if customers use your Meta app. As in the README's *Go live with WhatsApp* |
| `META_APP_ID`, `WHATSAPP_SIGNUP_CONFIG_ID` | Only for *Connect with Facebook* |

Leave out `UPLOAD_DIR`, `WORKER_CONCURRENCY` and `DATABASE_POOL_SIZE`: they don't apply on Vercel.

To make a random value in PowerShell:

```powershell
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```

## 4. Deploy

**Deployments → Redeploy** the latest deployment. The build applies the database migrations, then builds the app.

## 5. Create your admin login

Run this on your own computer, pointed at the Neon database. Copy `DATABASE_URL_UNPOOLED` from Vercel's environment variables, and paste it where the command shows `<paste here>`:

```powershell
$env:DATABASE_URL = "<paste here>"; npm run admin:create -- admin@yourcompany.com "Your Name"
```

It asks for a password (hidden). Close that PowerShell window afterwards, so the database address doesn't stay in it. Then sign in at `https://your-address/admin/login`.

## 6. Add your domain

1. **Settings → Domains**: add your domain and follow Vercel's DNS instructions. Vercel handles HTTPS.
2. Set `APP_URL` to `https://your-domain` and redeploy, so email links use it.

## 7. Connect the webhooks

- **Your own Meta app**, if customers share it (WhatsApp → Configuration): Callback URL `https://your-domain/api/webhooks/whatsapp`, the same verify token as `WHATSAPP_VERIFY_TOKEN`, then subscribe to **messages**. Customers with their own Meta app find their webhook details in Settings.
- **Razorpay** (Settings → Webhooks): `https://your-domain/api/webhooks/razorpay`. Enter the keys and webhook secret at `/admin/razorpay`.

## 8. Check it

Open **Admin → System health**. On Vercel it checks the Blob store, Redis and the cron secret instead of the uploads folder and worker. Then:

1. Send yourself a photo from the inbox (tests Blob uploads).
2. Reply from your phone (tests the Meta webhook).
3. Add a follow-up due in five minutes (tests the scheduler).

## The scheduler

Reminders, morning summaries and scheduled broadcasts are sent by `/api/cron`, which needs calling regularly.

**On the Hobby plan** Vercel runs cron jobs only once a day, so GitHub Actions calls it every 5 minutes instead (`.github/workflows/scheduler.yml`, free for public repositories). In GitHub, open the repository's **Settings → Secrets and variables → Actions**:

1. **Secrets** tab → **New repository secret**: name `CRON_SECRET`, value the same as `CRON_SECRET` in Vercel.
2. **Variables** tab → **New repository variable**: name `RELAY_URL`, value your address, e.g. `https://relay-nine-kappa.vercel.app` (no `/` at the end).
3. **Actions** tab → **Scheduler** → **Run workflow** once to check it. Its log shows `{"ok":true,…}`.

GitHub sometimes runs scheduled jobs a few minutes late, so a reminder can arrive up to about 10 minutes after it's due. The daily Vercel cron job is a fallback.

**On Pro**, change the schedule in `vercel.json` to `"* * * * *"` (every minute) and delete `.github/workflows/scheduler.yml`. An outside scheduler such as cron-job.org works too: call `/api/cron` with the header `Authorization: Bearer <your CRON_SECRET>`.

## Updating

Push to the repository's main branch. Vercel builds it, applies any new database migrations, and switches over with no downtime.

## Moving from a Docker server

- **Database:** `pg_dump` the old database and restore it into Neon (Neon's docs describe this). Do it before the first customer uses the new address.
- **Files:** files already in the old `uploads` folder aren't copied to Blob. Messages that used them show "File missing" on Vercel. New files go to Blob.

## Troubleshooting

| What you see | Cause and fix |
| --- | --- |
| "Hobby accounts are limited to daily cron jobs" | `vercel.json` asks for every minute. On Hobby keep it daily and use the GitHub scheduler (see *The scheduler*). |
| "Relay can't be built yet" | The build lists the missing settings. Add them, then redeploy. |
| Build fails at `prisma migrate deploy` | Neon isn't connected, or `DATABASE_URL_UNPOOLED` is missing for that environment (Production or Preview). |
| "File storage isn't set up on this server yet" when attaching a file | No Blob store connected. Connect one, then redeploy. |
| Reminders and scheduled broadcasts never go out | `CRON_SECRET` is missing or under 16 characters (System health shows it), or the GitHub scheduler isn't set up: check the **Actions → Scheduler** log. |
| Other people's messages only appear after a refresh | `REDIS_URL` isn't set or is wrong. System health shows it. |
| A broadcast stays at "Sending" for a while | Large broadcasts continue at each scheduler run. If it hasn't moved for 15 minutes, check the function logs for `/api/cron`. |
