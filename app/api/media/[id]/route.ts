// Serves a stored file to members of its workspace only. Supports byte ranges so audio and video can seek.
// A file a customer sent that couldn't be copied from WhatsApp yet is fetched on first open.
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { isBlobKey, loadFile, openBlob } from "@/lib/storage";
import { fetchInboundMedia } from "@/lib/messaging";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  let media = await prisma.media.findUnique({ where: { id }, include: { workspace: true } });
  if (!media || !s.memberships.some((m) => m.workspaceId === media!.workspaceId)) {
    return new Response("Not found", { status: 404 });
  }
  if (!media.storageKey) {
    try {
      media = { ...(await fetchInboundMedia(media.workspace, media)), workspace: media.workspace };
    } catch (e) {
      console.error("On-demand media download failed", e);
      return new Response("This file is no longer available from WhatsApp.", { status: 410 });
    }
  }

  const inlineType = /^(image|video|audio)\/|^application\/pdf$/.test(media.mimeType);
  const asDownload = new URL(req.url).searchParams.has("download");
  const base: Record<string, string> = {
    "Content-Type": media.mimeType,
    "Content-Disposition": `${inlineType && !asDownload ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(media.fileName || "file")}`,
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  };

  // Vercel Blob: stream it through (Vercel caps buffered responses at about 4.5 MB), passing the
  // byte range on so audio and video can seek.
  if (isBlobKey(media.storageKey)) {
    const range = req.headers.get("range");
    const blob = await openBlob(media.storageKey, range && /^bytes=\d*-\d*$/.test(range) ? range : null).catch((e) => {
      console.error("Blob read failed", e);
      return null;
    });
    if (!blob) return new Response("File missing", { status: 410 });
    const headers = { ...base };
    if (blob.contentLength) headers["Content-Length"] = blob.contentLength;
    if (blob.contentRange) headers["Content-Range"] = blob.contentRange;
    return new Response(blob.stream, { status: blob.status, headers });
  }

  let data: Buffer;
  try {
    data = await loadFile(media.storageKey);
  } catch {
    return new Response("File missing", { status: 410 });
  }
  const headers = base;

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (range && (range[1] || range[2])) {
    const size = data.length;
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new Response(new Uint8Array(data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
}
