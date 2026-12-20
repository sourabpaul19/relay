// Razorpay webhook. Dashboard → Settings → Webhooks:
//   URL: https://YOUR_DOMAIN/api/webhooks/razorpay   Secret: RAZORPAY_WEBHOOK_SECRET
//   Events: subscription.activated, .charged, .pending, .halted, .cancelled, .completed, .paused, .resumed
import { handleRazorpayEvent } from "@/lib/billing";
import { verifyWebhookSignature } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    await handleRazorpayEvent(JSON.parse(raw));
  } catch (e) {
    console.error("Razorpay webhook error", e);
    return new Response("Error", { status: 500 }); // Razorpay retries
  }
  return new Response("OK");
}
