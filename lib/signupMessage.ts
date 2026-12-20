// Reads the messages Meta's Embedded Signup popup posts to the page. Browser-safe (no Node imports).

export type SignupEvent =
  | { kind: "finish"; phoneNumberId: string; wabaId: string; businessId: string }
  | { kind: "cancel"; step: string }
  | { kind: "error"; message: string; code: string; sessionId: string };

/** Only messages from facebook.com or its subdomains count. (Meta's sample uses endsWith("facebook.com"), which would also accept e.g. evilfacebook.com.) */
export function isMetaOrigin(origin: string) {
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && (u.hostname === "facebook.com" || u.hostname.endsWith(".facebook.com"));
  } catch {
    return false;
  }
}

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{5,25}$/.test(v);

/** Reads a window "message" event from Meta's popup. Returns null for anything else. */
export function parseSignupMessage(origin: string, raw: unknown): SignupEvent | null {
  if (!isMetaOrigin(origin)) return null;
  let msg: unknown = raw;
  if (typeof raw === "string") {
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== "object") return null;
  const m = msg as { type?: unknown; event?: unknown; data?: Record<string, unknown> };
  if (m.type !== "WA_EMBEDDED_SIGNUP") return null;
  const d = m.data ?? {};
  if (m.event === "FINISH" || m.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
    if (!isId(d.phone_number_id) || !isId(d.waba_id)) return null;
    return { kind: "finish", phoneNumberId: d.phone_number_id, wabaId: d.waba_id, businessId: isId(d.business_id) ? d.business_id : "" };
  }
  if (m.event === "CANCEL") return { kind: "cancel", step: String(d.current_step ?? "") };
  if (m.event === "ERROR") {
    return {
      kind: "error",
      message: String(d.error_message ?? "Meta reported an error."),
      code: String(d.error_code ?? ""),
      sessionId: String(d.session_id ?? ""),
    };
  }
  return null;
}

/** Plain words for the step a customer closed the popup on. */
export function cancelText(step: string) {
  const where: Record<string, string> = {
    PHONE_NUMBER_SETUP: "while adding the phone number",
    PHONE_NUMBER_VERIFICATION: "while verifying the phone number",
    WABA_SETUP: "while setting up the WhatsApp account",
    BUSINESS_ACCOUNT_SELECTION: "while choosing the business",
  };
  return `The Meta window was closed ${where[step] ?? "before the setup finished"}. Nothing was connected. You can start again at any time.`;
}
