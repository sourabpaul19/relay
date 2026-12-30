// Plain-language explanations for common WhatsApp Cloud API error codes.
// Meta's own text (e.g. "(#131030) Recipient phone number not in allowed list") is kept in the
// database as it is; these explanations are added wherever the error is shown. Browser-safe.

export type WaErrorHelp = { code: number; title: string; help: string };

const HELP: Record<number, { title: string; help: string }> = {
  131030: {
    title: "This number isn't on your test number's allowed list",
    help: "You're sending from Meta's test number, which can only message up to 5 numbers you've verified. Add this number in Meta (your app → WhatsApp → API Setup → To → Manage phone number list), or connect your real business number to message anyone.",
  },
  131047: {
    title: "More than 24 hours since the customer last messaged you",
    help: "WhatsApp only allows free text within 24 hours of the customer's last message. Send an approved template instead (Template tab); once they reply you can chat freely again.",
  },
  470: {
    title: "More than 24 hours since the customer last messaged you",
    help: "WhatsApp only allows free text within 24 hours of the customer's last message. Send an approved template instead.",
  },
  132001: {
    title: "Meta doesn't have this template",
    help: "The template exists in Relay but not in your WhatsApp account, or not in this language. Submit it to Meta from Templates and wait for approval, then click Sync from Meta.",
  },
  132000: {
    title: "The template's blanks don't match",
    help: "The number of values filled in doesn't match the {{1}}, {{2}}… blanks Meta approved. Click Sync from Meta in Templates, then try again.",
  },
  132012: {
    title: "A template value is in the wrong format",
    help: "One of the values filled into the template isn't what Meta expects (for example text where a date or link should be). Check the template in Templates and try again.",
  },
  132005: { title: "The template message is too long", help: "With the values filled in, the message is over WhatsApp's length limit. Use shorter values." },
  132007: { title: "Meta's content rules blocked this template", help: "The text breaks a WhatsApp formatting or content rule. Edit the template and submit it to Meta again." },
  132015: { title: "Meta paused this template", help: "Too many customers blocked or reported messages from it. Edit it and submit again, or use another template." },
  132016: { title: "Meta turned this template off", help: "It was paused repeatedly for low quality. Create a new template instead." },
  131026: {
    title: "WhatsApp couldn't deliver to this number",
    help: "The number may not be on WhatsApp, may use a very old version, or may not have accepted WhatsApp's latest terms. Check the number with the customer.",
  },
  131049: {
    title: "Meta held back this marketing message",
    help: "WhatsApp limits how many marketing messages each person receives. It isn't an error with your account; try again later or send a utility message.",
  },
  131050: { title: "The customer turned off marketing messages", help: "They chose not to receive marketing messages from businesses. You can still reply when they message you." },
  131051: { title: "WhatsApp doesn't support this kind of message", help: "Send text, a photo, a video, a voice note or a document instead." },
  131053: { title: "The file couldn't be sent", help: "WhatsApp couldn't take the attachment. Check its type and size (photos up to 5 MB, videos and voice notes up to 16 MB, documents up to 100 MB)." },
  131056: { title: "Too many messages to this person too quickly", help: "Wait a little before sending this customer more messages." },
  130429: { title: "Sending too fast", help: "WhatsApp limits how many messages per second a number can send. Relay will catch up; try again in a minute." },
  131048: { title: "Sending was limited for spam", help: "Too many messages from this number were blocked or reported. Pause broadcasts, check WhatsApp Manager for your quality rating, and only message people who expect it." },
  131042: { title: "There's a payment problem with your WhatsApp account", help: "Add or fix the payment method in WhatsApp Manager (business.facebook.com → Payment settings), then try again." },
  131031: { title: "Your WhatsApp account is locked", help: "Meta restricted this account, often for a policy issue. Check WhatsApp Manager and Business Support Home for the reason." },
  368: { title: "Temporarily blocked by Meta", help: "This number was blocked for a policy reason. Check WhatsApp Manager and Business Support Home." },
  131021: { title: "You can't message your own business number", help: "The customer's number is the same as the number sending. Check the contact's number." },
  131008: { title: "Something required was missing", help: "Relay sent the message without a required value. Try again; if it keeps happening, contact support." },
  131009: { title: "A value in the message wasn't accepted", help: "Check the customer's number and the message content, then try again." },
  133010: { title: "Your number isn't registered with WhatsApp yet", help: "Finish adding the number in Meta, or reconnect it in Settings → WhatsApp Business connection." },
  133005: { title: "The two-step verification PIN doesn't match", help: "Reset the number's PIN in WhatsApp Manager, then reconnect in Settings." },
  190: {
    title: "The WhatsApp access token has expired or is invalid",
    help: "Reconnect in Settings → WhatsApp Business connection. Meta's temporary token lasts 24 hours; use a permanent system user token, or Connect with Facebook.",
  },
  10: { title: "The access token doesn't have permission", help: "The token needs the whatsapp_business_messaging and whatsapp_business_management permissions for this WhatsApp account. Reconnect in Settings." },
  200: { title: "The access token doesn't have permission", help: "The token needs the whatsapp_business_messaging and whatsapp_business_management permissions for this WhatsApp account. Reconnect in Settings." },
  4: { title: "Too many requests to Meta", help: "Meta is limiting requests for a moment. Try again in a few minutes." },
  80007: { title: "Too many requests to Meta", help: "Meta is limiting requests for this WhatsApp account. Try again in a few minutes." },
  131000: { title: "WhatsApp had a temporary problem", help: "Something went wrong on Meta's side. Try again in a few minutes." },
  131016: { title: "WhatsApp is temporarily unavailable", help: "Meta's service is overloaded or down. Try again in a few minutes." },
};

/** Finds Meta's error code in an error text such as "(#131030) Recipient…" or "Error 131047: …". */
export function waErrorCode(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.match(/\(#(\d{1,6})\)/) ?? raw.match(/\b(?:code|error)\s*:?\s*#?(\d{1,6})\b/i);
  return m ? Number(m[1]) : null;
}

export function explainWaError(raw: string | null | undefined): WaErrorHelp | null {
  const code = waErrorCode(raw);
  if (code === null) return null;
  const h = HELP[code];
  return h ? { code, ...h } : null;
}

/** A broadcast message is tried this many times in all when the trouble is temporary. */
export const MAX_ATTEMPTS = 4;

/** Starts the error when WhatsApp couldn't be reached at all, so nothing was sent (lib/whatsapp.ts). */
export const UNREACHABLE = "Couldn't reach WhatsApp";

const TEMPORARY = new Set([2, 4, 80007, 130429, 131000, 131016, 131056, 131057]);

/**
 * Worth sending again soon by itself. Only when it's certain the message didn't go out: a request
 * that timed out may have arrived, and trying again could message the customer twice.
 */
export function isTemporaryWaError(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const code = waErrorCode(raw);
  return raw.startsWith(UNREACHABLE) || (code !== null && (TEMPORARY.has(code) || code === 429 || code === 503));
}

/** One line for an error banner: the explanation when known, otherwise Meta's text. */
export function describeWaError(raw: string | null | undefined): string {
  const e = explainWaError(raw);
  if (!e) return raw || "WhatsApp error";
  return `${e.title}. ${e.help} (WhatsApp error ${e.code})`;
}
