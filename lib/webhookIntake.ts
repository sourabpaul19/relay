// What both WhatsApp webhook addresses do once a payload's signature has been checked.
import { deriveToken } from "./crypto";
import { enqueue, usesWorkerQueue } from "./queue";

/** The "Verify token" a workspace pastes into its own Meta app. */
export const workspaceVerifyToken = (workspaceId: string) => deriveToken("whatsapp-webhook", workspaceId);

export async function receiveWhatsApp(raw: string, workspaceId?: string) {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  try {
    const job = { payload, workspaceId };
    if (usesWorkerQueue()) await enqueue("whatsapp.webhook", job);
    else await (await import("./jobs")).runJob("whatsapp.webhook", job);
  } catch (e) {
    console.error("Failed to handle webhook", e);
    return new Response("Retry", { status: 500 }); // Meta will retry
  }
  return new Response("OK", { status: 200 });
}
