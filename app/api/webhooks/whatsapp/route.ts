// Meta WhatsApp Cloud API webhook for the platform's own Meta app: every number connected with
// Facebook (Embedded Signup) and numbers the platform added to its app. Customers with their own
// Meta app use /api/webhooks/whatsapp/<workspace id> instead.
// Meta App Dashboard → WhatsApp → Configuration:
//   Callback URL: https://YOUR_DOMAIN/api/webhooks/whatsapp
//   Verify token: WHATSAPP_VERIFY_TOKEN     Subscribe to the "messages" field.
// Payloads are verified first. With the worker queue (Docker + Redis) they're queued and
// acknowledged at once; otherwise (Vercel, local) they're processed before answering, so a
// failure returns 500 and Meta sends the payload again. Repeats are skipped by message id.
import { receiveWhatsApp } from "@/lib/webhookIntake";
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
  return receiveWhatsApp(raw);
}
