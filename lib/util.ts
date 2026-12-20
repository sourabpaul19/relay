// Shared helpers, safe for both server and client code.

export function normalizePhone(input: string) {
  return (input || "").replace(/\D/g, "").replace(/^00/, "");
}

export const validPhone = (digits: string) => digits.length >= 8 && digits.length <= 15;

export const fmtPhone = (p: string) => (p ? "+" + p : "");

export function parseTags(s: string | null | undefined): string[] {
  return (s || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function cleanTag(t: string) {
  return t.trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, "-").slice(0, 40);
}

export function serializeTags(tags: string[]) {
  const unique = Array.from(new Set(tags.map(cleanTag).filter(Boolean)));
  return unique.length ? `,${unique.join(",")},` : ",";
}

export const addTagTo = (s: string, tag: string) => serializeTags([...parseTags(s), tag]);

/** Prisma filter: contact has exactly this tag. */
export const tagWhere = (tag: string) => ({ tags: { contains: `,${cleanTag(tag)},` } });

/** Highest {{n}} placeholder in a WhatsApp template body. */
export function countVars(body: string) {
  const nums = (body.match(/\{\{\s*(\d+)\s*\}\}/g) || []).map((m) => Number(m.replace(/\D/g, "")));
  return nums.length ? Math.max(...nums) : 0;
}

export function renderTemplate(body: string, vars: string[]) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => vars[Number(n) - 1] || `{{${n}}}`);
}

export function initials(name: string) {
  return (
    (name || "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]!.toUpperCase())
      .join("") || "#"
  );
}

export function fmtTime(d: string | Date | null | undefined) {
  if (!d) return "";
  const x = new Date(d);
  const now = new Date();
  if (x.toDateString() === now.toDateString()) {
    return x.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const days = (now.getTime() - x.getTime()) / 86400000;
  if (days < 6 && days > 0) return x.toLocaleDateString([], { weekday: "short" });
  return x.toLocaleDateString([], { day: "numeric", month: "short" });
}

export function fmtDateTime(d: string | Date | null | undefined) {
  if (!d) return "";
  return new Date(d).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const fmtMoney = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 0 }); // fixed locale: server and browser must render the same text

/** Compact age: "now", "5m", "3h", "2d". */
export function fmtAgo(d: string | Date | null | undefined) {
  if (!d) return "";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export type MediaKind = "image" | "video" | "audio" | "voice" | "document" | "sticker";

/** Text stored as the message body (and shown in the chat list) for media without a caption. */
export function mediaLabel(kind: string, fileName = "") {
  switch (kind) {
    case "image":
      return "📷 Photo";
    case "video":
      return "🎥 Video";
    case "voice":
      return "🎤 Voice message";
    case "audio":
      return "🎵 Audio";
    case "sticker":
      return "💟 Sticker";
    default:
      return `📄 ${fileName || "Document"}`;
  }
}

/** True when a media message's body is only the automatic label (so the bubble shows no text). */
export const isMediaPlaceholder = (body: string, kind: string, fileName = "") =>
  body === mediaLabel(kind, fileName) || /^\[[a-z ]+\]/.test(body);

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 0:07, 1:23, 1:02:03 */
export function fmtClock(secs: number) {
  if (!Number.isFinite(secs) || secs < 0) secs = 0;
  const s = Math.floor(secs % 60), m = Math.floor(secs / 60) % 60, h = Math.floor(secs / 3600);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
