# Deploying to a VPS with Docker

About 20 minutes. You need a domain, and a Linux VPS with at least **2 GB RAM** (for example Hetzner CX22, DigitalOcean 2 GB, AWS Lightsail 2 GB) running Ubuntu 22.04/24.04.

## 1. Prepare the server

```bash
# as root, or a sudo user
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

Point your domain's DNS **A record** (e.g. `crm.yourdomain.com`) at the server's IP and wait until it resolves.

## 2. Get the code and configure

```bash
git clone <your-repo-url> /opt/relay && cd /opt/relay
cp .env.example .env
nano .env
```

Set at least:

| Variable | Value |
|---|---|
| `DOMAIN` | `crm.yourdomain.com` |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `AUTH_SECRET` | `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | `openssl rand -hex 32` (keep it safe: it decrypts saved WhatsApp and Razorpay secrets) |
| `WHATSAPP_VERIFY_TOKEN` | any random string; only if customers use your Meta app |
| `WHATSAPP_APP_SECRET` | from your Meta app; only if customers use it |
| `SMTP_URL`, `EMAIL_FROM` | your email provider (Amazon SES, Postmark, Brevo, Zoho…) |
| `NEXT_PUBLIC_APP_NAME` | your product name |

`DATABASE_URL`, `REDIS_URL` and `APP_URL` are set by `docker-compose.yml`, so leave them as they are.

## 3. Start

```bash
docker compose up -d --build
docker compose logs -f app     # wait for "Ready", then Ctrl+C
```

Create your platform admin login (it asks for a password; use an email that won't also be a customer account):

```bash
docker compose exec app npm run admin:create -- admin@yourdomain.com "Your Name"
```

Then sign in at `https://crm.yourdomain.com/admin/login` to manage customer accounts and see platform reports. Customers sign up and sign in at the normal pages and never see the admin area. Database migrations run automatically on every start. There's no demo data in production.

Check health anytime: `curl https://crm.yourdomain.com/api/health`.

## 4. Connect the webhooks

- **Your own Meta app**, if customers share it → WhatsApp → Configuration: callback `https://crm.yourdomain.com/api/webhooks/whatsapp`, your verify token, subscribe to `messages`. Customers with their own Meta app find their webhook details in Settings.
- **Razorpay** → Webhooks: `https://crm.yourdomain.com/api/webhooks/razorpay`. Enter the keys and webhook secret at `/admin/razorpay` (see "Selling it" in the README).

## 5. Backups

```bash
chmod +x scripts/backup.sh
crontab -e
# add:
30 2 * * * cd /opt/relay && ./scripts/backup.sh >> backups/backup.log 2>&1
```

This keeps 14 days of database dumps and media archives in `/opt/relay/backups`. **Also copy them off the server** (for example `rclone` to Backblaze B2 or S3).

Restore a database dump:

```bash
docker compose exec -T postgres pg_restore -U relay -d relay --clean --if-exists < backups/db-YYYYMMDD-HHMMSS.dump
```

## Updating

```bash
cd /opt/relay && git pull && docker compose up -d --build
```

## Scaling

- **More throughput:** raise `WORKER_CONCURRENCY`, or run more workers with `docker compose up -d --scale worker=3`.
- **Bigger database:** move Postgres to a managed service and point `DATABASE_URL` at it (remove the `postgres` service).
- **Several web servers:** media uploads live in the `uploads` volume, so put them on shared storage first.

## Troubleshooting

| Symptom | Check |
|---|---|
| No HTTPS / certificate errors | DNS must point at the server *before* starting; ports 80 and 443 must be open. `docker compose logs caddy` |
| Messages not arriving | Meta webhook subscribed to `messages`? App secret correct (in Settings, or `WHATSAPP_APP_SECRET`)? `docker compose logs app worker` |
| Broadcasts stuck on "Queued" | The worker must be running: `docker compose ps worker` |
| Emails not sent | Without `SMTP_URL` they're printed to `docker compose logs app`. Invite links are also shown in Settings. |
