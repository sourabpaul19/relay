// Client for the official WhatsApp Business Cloud API (Meta Graph API).
import { createHmac, timingSafeEqual } from "node:crypto";
import { decrypt } from "./crypto";
import { UNREACHABLE } from "./waErrors";

export type WaCreds = {
  waPhoneNumberId: string | null;
  waAccessToken: string | null;
  waBusinessAccountId: string | null;
};

const base = () => `https://graph.facebook.com/${process.env.GRAPH_API_VERSION || "v23.0"}`;

/** A workspace is "live" once it has a phone number ID and access token. Otherwise it runs in sandbox mode. */
export const isLive = (ws: WaCreds) => !!(ws.waPhoneNumberId && ws.waAccessToken);

const auth = (ws: WaCreds) => ({ Authorization: `Bearer ${decrypt(ws.waAccessToken)}` });

async function graph<T = Record<string, unknown>>(
  ws: WaCreds,
  path: string,
  init?: { method?: string; body?: unknown; form?: FormData }
): Promise<T> {
  const res = await fetch(`${base()}/${path}`, {
    method: init?.method || "GET",
    headers: init?.form ? auth(ws) : { ...auth(ws), "Content-Type": "application/json" },
    body: init?.form ?? (init?.body ? JSON.stringify(init.body) : undefined),
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  }).catch((e) => {
    // Never connected, so nothing was sent and it's safe to try again.
    const code = (e as { cause?: { code?: string } }).cause?.code;
    if (code && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) throw new Error(`${UNREACHABLE} (${code})`);
    throw e;
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (json as { error?: { message?: string; error_user_msg?: string; code?: number } }).error;
    const text = err?.error_user_msg || err?.message || `WhatsApp API error ${res.status}`;
    // Keep Meta's code with the text, so it can be explained to the user (lib/waErrors.ts).
    throw new Error(err?.code && !text.includes(`(#${err.code})`) ? `(#${err.code}) ${text}` : text);
  }
  return json as T;
}

type SendResult = { messages?: { id: string }[] };

/** replyTo: the WhatsApp id (wamid) of the message being quoted. */
async function send(ws: WaCreds, payload: Record<string, unknown>, replyTo?: string | null) {
  const context = replyTo ? { context: { message_id: replyTo } } : {};
  const j = await graph<SendResult>(ws, `${ws.waPhoneNumberId}/messages`, {
    method: "POST",
    body: { messaging_product: "whatsapp", recipient_type: "individual", ...context, ...payload },
  });
  return j.messages?.[0]?.id ?? "";
}

export const sendText = (ws: WaCreds, to: string, body: string, replyTo?: string | null) =>
  send(ws, { to, type: "text", text: { body, preview_url: true } }, replyTo);

/** Reacts to a message with an emoji; an empty emoji removes the reaction. */
export const sendReaction = (ws: WaCreds, to: string, messageId: string, emoji: string) =>
  send(ws, { to, type: "reaction", reaction: { message_id: messageId, emoji } });

export function sendMedia(
  ws: WaCreds,
  to: string,
  kind: "image" | "video" | "audio" | "document",
  waMediaId: string,
  caption?: string,
  fileName?: string,
  voice = false,
  replyTo?: string | null
) {
  const obj: Record<string, string | boolean> = { id: waMediaId };
  if (caption && kind !== "audio") obj.caption = caption;
  if (kind === "audio" && voice) obj.voice = true; // shows as a playable voice message (OGG/Opus only)
  if (kind === "document" && fileName) obj.filename = fileName;
  return send(ws, { to, type: kind, [kind]: obj }, replyTo);
}

export type TemplateSend = {
  name: string;
  language: string;
  bodyParams: string[];
  header?: { kind: "image" | "video" | "document"; waMediaId: string; fileName?: string };
  /** Payloads for the template's quick-reply buttons, in order; they come back when the customer taps one. */
  buttonPayloads?: string[];
};

/** A message with up to 3 reply buttons. Only allowed inside the 24-hour window. */
export const sendButtons = (ws: WaCreds, to: string, body: string, buttons: { id: string; title: string }[]) =>
  send(ws, {
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
    },
  });

export function sendTemplate(ws: WaCreds, to: string, t: TemplateSend) {
  const components: Record<string, unknown>[] = [];
  if (t.header) {
    const media: Record<string, string> = { id: t.header.waMediaId };
    if (t.header.kind === "document" && t.header.fileName) media.filename = t.header.fileName;
    components.push({ type: "header", parameters: [{ type: t.header.kind, [t.header.kind]: media }] });
  }
  if (t.bodyParams.length) {
    components.push({
      type: "body",
      parameters: t.bodyParams.map((text) => ({ type: "text", text: text || "-" })),
    });
  }
  (t.buttonPayloads ?? []).forEach((payload, index) => {
    if (payload) components.push({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload }] });
  });
  return send(ws, {
    to,
    type: "template",
    template: { name: t.name, language: { code: t.language }, ...(components.length ? { components } : {}) },
  });
}

/** Uploads a file to Meta; the returned media id can be reused for ~30 days. */
export async function uploadMedia(ws: WaCreds, data: Buffer, mime: string, fileName: string) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mime);
  form.append("file", new Blob([new Uint8Array(data)], { type: mime }), fileName || "file");
  const j = await graph<{ id: string }>(ws, `${ws.waPhoneNumberId}/media`, { method: "POST", form });
  return j.id;
}

/** WhatsApp's own limit for media customers send. */
export const MAX_INBOUND_BYTES = 100 * 1024 * 1024;

/** Downloads an inbound media file (two steps: resolve URL, then fetch with the token). */
export async function downloadMedia(ws: WaCreds, mediaId: string) {
  const info = await graph<{ url: string; mime_type: string; file_size?: number }>(ws, mediaId);
  if ((info.file_size ?? 0) > MAX_INBOUND_BYTES) throw new Error("File is larger than 100 MB.");
  const res = await fetch(info.url, { headers: auth(ws), signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Media download failed (${res.status})`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_INBOUND_BYTES) throw new Error("File is larger than 100 MB.");
  return { data, mime: (info.mime_type || "application/octet-stream").toLowerCase() };
}

export type TemplateButton = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; url?: string; phone?: string };

export type RemoteTemplate = {
  name: string;
  language: string;
  status: string;
  category: string;
  components?: {
    type: string;
    format?: string;
    text?: string;
    buttons?: { type: string; text: string; url?: string; phone_number?: string }[];
  }[];
};

export async function listTemplates(ws: WaCreds) {
  if (!ws.waBusinessAccountId) throw new Error("Add your WhatsApp Business Account ID in Settings first.");
  const out: RemoteTemplate[] = [];
  let next: string | null = `${ws.waBusinessAccountId}/message_templates?fields=name,language,status,category,components&limit=100`;
  while (next && out.length < 2000) {
    const j: { data: RemoteTemplate[]; paging?: { next?: string } } = await graph(ws, next);
    out.push(...(j.data || []));
    next = j.paging?.next ? j.paging.next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, "") : null;
  }
  return out;
}

export async function createTemplate(
  ws: WaCreds,
  t: { name: string; language: string; category: string; body: string; headerText: string; footer: string; buttons: TemplateButton[] },
  varCount: number
) {
  if (!ws.waBusinessAccountId) throw new Error("Add your WhatsApp Business Account ID in Settings first.");
  const components: Record<string, unknown>[] = [];
  if (t.headerText) components.push({ type: "HEADER", format: "TEXT", text: t.headerText });
  components.push({
    type: "BODY",
    text: t.body,
    ...(varCount ? { example: { body_text: [Array.from({ length: varCount }, (_, i) => `Sample ${i + 1}`)] } } : {}),
  });
  if (t.footer) components.push({ type: "FOOTER", text: t.footer });
  if (t.buttons.length) {
    components.push({
      type: "BUTTONS",
      buttons: t.buttons.map((b) =>
        b.type === "URL"
          ? { type: "URL", text: b.text, url: b.url }
          : b.type === "PHONE_NUMBER"
            ? { type: "PHONE_NUMBER", text: b.text, phone_number: b.phone }
            : { type: "QUICK_REPLY", text: b.text }
      ),
    });
  }
  const j = await graph<{ status?: string }>(ws, `${ws.waBusinessAccountId}/message_templates`, {
    method: "POST",
    body: { name: t.name, language: t.language, category: t.category, components },
  });
  return (j.status || "PENDING").toUpperCase();
}

export async function phoneInfo(ws: WaCreds) {
  return graph<{ display_phone_number?: string; verified_name?: string; quality_rating?: string }>(
    ws,
    `${ws.waPhoneNumberId}?fields=display_phone_number,verified_name,quality_rating`
  );
}

/** Turns on webhooks from this WhatsApp account to the Meta app the token belongs to. */
export const subscribeApp = (ws: WaCreds) => graph(ws, `${ws.waBusinessAccountId}/subscribed_apps`, { method: "POST" });

/** Whether any Meta app gets this WhatsApp account's webhooks. */
export async function hasSubscribedApp(ws: WaCreds) {
  const r = await graph<{ data?: unknown[] }>(ws, `${ws.waBusinessAccountId}/subscribed_apps`);
  return !!r.data?.length;
}

/** Throws when the app secret isn't from the same Meta app as the access token (Meta checks the proof). */
export function checkAppSecret(ws: WaCreds, appSecret: string) {
  const proof = createHmac("sha256", appSecret).update(decrypt(ws.waAccessToken)).digest("hex");
  return graph(ws, `${ws.waPhoneNumberId}?fields=id&appsecret_proof=${proof}`);
}

/** Verifies Meta's X-Hub-Signature-256 header. Required in production. */
export function verifySignature(raw: string, header: string | null, secret = process.env.WHATSAPP_APP_SECRET) {
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}
