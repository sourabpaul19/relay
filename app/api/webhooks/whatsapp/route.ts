// Meta WhatsApp Cloud API webhook.
// Meta App Dashboard → WhatsApp → Configuration:
//   Callback URL: https://YOUR_DOMAIN/api/webhooks/whatsapp
//   Verify token: WHATSAPP_VERIFY_TOKEN     Subscribe to the "messages" field.
// Payloads are verified first. With the worker queue (Docker + Redis) they're queued and
// acknowledged at once; otherwise (Vercel, local) they're processed before answering, so a
// failure returns 500 and Meta sends the payload again. Repeats are skipped by message id.
import { enqueue, usesWorkerQueue } from "@/lib/queue";
import { verifySignature } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  try {
    if (usesWorkerQueue()) await enqueue("whatsapp.webhook", { payload });
    else await (await import("@/lib/jobs")).runJob("whatsapp.webhook", { payload });
  } catch (e) {
    console.error("Failed to handle webhook", e);
    return new Response("Retry", { status: 500 }); // Meta will retry
  }
  return new Response("OK", { status: 200 });
}
