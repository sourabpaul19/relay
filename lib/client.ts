// Browser-side fetch helper for the app's JSON API.
export async function api<T = Record<string, unknown>>(
  url: string,
  method: string = "GET",
  body?: unknown
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  // The status lets a form react to a particular refusal (e.g. 409 = that time is taken).
  if (!res.ok) throw Object.assign(new Error((json as { error?: string }).error || `Request failed (${res.status})`), { status: res.status });
  return json as T;
}

export type UploadedMedia = { id: string; kind: string; fileName: string; mimeType: string; size: number };

let direct: Promise<boolean> | null = null;

/**
 * Uploads a file for sending on WhatsApp. voice: a recorded OGG/Opus voice note.
 * When the server stores files in Vercel Blob, the file goes straight to Blob (Vercel caps
 * request bodies at about 4.5 MB); otherwise it's posted to /api/media.
 */
export async function uploadMedia(file: File, opts: { voice?: boolean } = {}): Promise<UploadedMedia> {
  direct ??= api<{ direct: boolean }>("/api/media").then((r) => r.direct).catch(() => { direct = null; return false; });
  if (await direct) {
    const mime = file.type || "application/octet-stream";
    const { pathname } = await api<{ pathname: string }>("/api/media", "POST", { step: "prepare", mime, size: file.size, fileName: file.name });
    const { upload } = await import("@vercel/blob/client");
    try {
      await upload(pathname, file, { access: "private", handleUploadUrl: "/api/media/upload", contentType: mime, multipart: file.size > 8 * 1024 * 1024 });
    } catch (e) {
      throw new Error(`Upload failed. ${e instanceof Error ? e.message : ""}`.trim());
    }
    return api<UploadedMedia>("/api/media", "POST", { step: "finish", pathname, fileName: file.name, voice: !!opts.voice });
  }
  const fd = new FormData();
  fd.append("file", file);
  if (opts.voice) fd.append("voice", "1");
  const res = await fetch("/api/media", { method: "POST", body: fd });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `Upload failed (${res.status})`);
  return json as UploadedMedia;
}

export type LiveEvent = {
  type: string;
  contactId?: string;
  broadcastId?: string;
  inbound?: { name: string; preview: string };
  notification?: { id: string; title: string; body: string; link: string; kind: string };
};

// One EventSource per tab, shared by every subscriber (sidebar, inbox, notifications).
type Sub = { onEvent: (e: LiveEvent) => void; onState: (connected: boolean) => void };
const subs = new Set<Sub>();
let es: EventSource | null = null;
let connected = false;

function ensureSource() {
  if (es || typeof EventSource === "undefined") return;
  es = new EventSource("/api/events");
  es.onopen = () => {
    connected = true;
    subs.forEach((s) => s.onState(true));
  };
  es.onerror = () => {
    connected = false;
    subs.forEach((s) => s.onState(false));
  };
  es.onmessage = (m) => {
    let e: LiveEvent;
    try {
      e = JSON.parse(m.data);
    } catch {
      return; // ignore malformed
    }
    subs.forEach((s) => s.onEvent(e));
  };
}

/**
 * Subscribes to the workspace's real-time event stream. Returns an unsubscribe function.
 * `onState` reports whether the stream is connected, so callers can fall back to polling.
 */
export function subscribeEvents(onEvent: (e: LiveEvent) => void, onState: (connected: boolean) => void = () => {}) {
  if (typeof EventSource === "undefined") {
    onState(false);
    return () => {};
  }
  const sub: Sub = { onEvent, onState };
  subs.add(sub);
  ensureSource();
  onState(connected);
  return () => {
    subs.delete(sub);
    if (subs.size === 0 && es) {
      es.close();
      es = null;
      connected = false;
    }
  };
}

/** Opens the global search / command palette. */
export function openSearch(query = "") {
  window.dispatchEvent(new CustomEvent("relay:search", { detail: query }));
}
