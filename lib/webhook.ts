// Parses Meta WhatsApp webhook payloads and feeds them into the messaging engine.
import { prisma } from "./db";
import { handleInbound, handleReaction, handleStatus, type Inbound } from "./messaging";
import { mediaLabel, type MediaKind } from "./util";

type MediaObj = { id: string; mime_type?: string; caption?: string; filename?: string; voice?: boolean };

export type WaMessage = {
  from: string;
  id: string;
  type: string;
  text?: { body: string };
  button?: { text: string; payload?: string };
  interactive?: { button_reply?: { id?: string; title: string }; list_reply?: { id?: string; title: string } };
  image?: MediaObj;
  video?: MediaObj;
  audio?: MediaObj;
  voice?: MediaObj;
  sticker?: MediaObj;
  document?: MediaObj;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  reaction?: { message_id?: string; emoji?: string };
  context?: { id?: string; from?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
};

type WaValue = {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: { id: string; status: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }[];
};

export type WaPayload = { entry?: { changes?: { value?: WaValue }[] }[] };

/** Turns one WhatsApp message into text + optional media reference. */
export function extract(m: WaMessage): Pick<Inbound, "body" | "kind" | "media"> {
  switch (m.type) {
    case "text":
      return { body: m.text?.body ?? "", kind: "text" };
    case "button":
      return { body: m.button?.text ?? "", kind: "text" };
    case "interactive":
      return { body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "", kind: "text" };
    case "image":
    case "video":
    case "audio":
    case "voice":
    case "sticker":
    case "document": {
      const o = m[m.type as "image"];
      // Voice notes arrive as type "audio" with voice: true (older payloads used type "voice").
      const kind: MediaKind = m.type === "voice" || (m.type === "audio" && o?.voice) ? "voice" : (m.type as MediaKind);
      const fileName = o?.filename || "";
      return {
        body: o?.caption?.trim() || mediaLabel(kind, fileName),
        kind: "media",
        media: o?.id ? { waMediaId: o.id, mime: o.mime_type, fileName, kind } : undefined,
      };
    }
    case "location": {
      const l = m.location;
      return {
        body: `📍 ${[l?.name, l?.address].filter(Boolean).join(", ")} https://maps.google.com/?q=${l?.latitude},${l?.longitude}`.trim(),
        kind: "media",
      };
    }
    case "contacts": {
      const c = m.contacts?.[0];
      return { body: `👤 ${c?.name?.formatted_name ?? "Contact"} ${c?.phones?.[0]?.phone ?? ""}`.trim(), kind: "media" };
    }
    case "reaction":
      return { body: `Reacted ${m.reaction?.emoji ?? ""}`, kind: "media" };
    default:
      return { body: `[${m.type} message]`, kind: "media" };
  }
}

/** Notes that webhooks arrive (shown in Settings), at most once a minute. */
async function markReceived(ws: { id: string; waWebhookLastAt: Date | null }) {
  if (ws.waWebhookLastAt && Date.now() - ws.waWebhookLastAt.getTime() < 60_000) return;
  await prisma.workspace.updateMany({ where: { id: ws.id }, data: { waWebhookLastAt: new Date() } });
}

/**
 * onlyWorkspaceId: the workspace whose own address received this. Its app secret signed the payload,
 * so numbers of any other workspace in it are ignored.
 */
export async function processWhatsAppPayload(payload: WaPayload, onlyWorkspaceId?: string) {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const pnid = value?.metadata?.phone_number_id;
      if (!value || !pnid) continue;
      const ws = await prisma.workspace.findUnique({ where: { waPhoneNumberId: pnid } });
      if (!ws) {
        console.warn(`Webhook for unknown phone_number_id ${pnid}`);
        continue;
      }
      if (onlyWorkspaceId && ws.id !== onlyWorkspaceId) {
        console.warn(`Webhook for workspace ${onlyWorkspaceId} named another workspace's number; ignored`);
        continue;
      }
      await markReceived(ws);
      for (const m of value.messages ?? []) {
        if (m.type === "reaction") {
          // Attach to the message it reacts to (an empty emoji removes the reaction).
          await handleReaction(ws, { from: m.from, waMessageId: m.reaction?.message_id, emoji: m.reaction?.emoji ?? "" });
          continue;
        }
        const name = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
        const buttonPayload = m.button?.payload ?? m.interactive?.button_reply?.id;
        await handleInbound(ws, { from: m.from, name, waMessageId: m.id, replyToWaId: m.context?.id, buttonPayload, ...extract(m) });
      }
      for (const s of value.statuses ?? []) await handleStatus(ws, s);
    }
  }
}
