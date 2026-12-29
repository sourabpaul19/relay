// Razorpay webhook. Dashboard → Settings → Webhooks:
//   URL: https://YOUR_DOMAIN/api/webhooks/razorpay   Secret: saved in Admin console → Billing settings, one for test and one for live
//   Events: subscription.activated, .charged, .pending, .halted, .cancelled, .completed, .paused, .resumed
import { handleRazorpayEvent } from "@/lib/billing";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { loadRazorpay, saveSetting } from "@/lib/razorpaySettings";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature");
  try {
    // The secret that matches tells test events from live ones.
    const s = await loadRazorpay();
    const mode = (["live", "test"] as const).find((m) => verifyWebhookSignature(raw, signature, s[m].webhookSecret));
    if (!mode) return new Response("Invalid signature", { status: 401 });
    await saveSetting(`razorpay.webhook.${mode}`, new Date().toISOString());
    // Live subscriptions keep renewing whatever the mode; test ones do nothing once live mode is on.
    if (mode === "test" && s.active !== "test") return new Response("Ignored: test mode is off");
    await handleRazorpayEvent(JSON.parse(raw), mode);
  } catch (e) {
    console.error("Razorpay webhook error", e);
    return new Response("Error", { status: 500 }); // Razorpay retries
  }
  return new Response("OK");
}
