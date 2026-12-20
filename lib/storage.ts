// File storage. Two places, chosen by the environment:
// - Vercel Blob (private) when BLOB_READ_WRITE_TOKEN is set, as on Vercel, whose disk doesn't last.
//   Keys look like "blob:<pathname>".
// - Otherwise the server's uploads folder (a Docker volume in production). Keys are plain paths.
// Keys of both kinds keep working whichever is configured now, so a move needs no data migration
// for new files (old disk files stay on disk).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { get, put } from "@vercel/blob";
import { HttpError } from "./errors";

/** True when files go to Vercel Blob. */
export const usesBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const BLOB = "blob:";

const ROOT = () => path.resolve(process.env.UPLOAD_DIR || "./uploads");

export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // WhatsApp's limit for video/audio; images are 5 MB

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "application/pdf": "pdf",
};

export function kindForMime(mime: string): "image" | "video" | "audio" | "document" {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

/** Formats WhatsApp accepts per kind (others are sent as documents). */
export const WA_IMAGE = ["image/jpeg", "image/png"];
export const WA_VIDEO = ["video/mp4", "video/3gpp"];
export const WA_AUDIO = ["audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr"];

/** Office documents and other files WhatsApp can send as documents. */
export const UPLOAD_TYPES = [
  "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/3gpp",
  "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr",
  "application/pdf", "text/plain",
  "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
const ALLOWED = /^(image\/(jpeg|png|webp)|video\/(mp4|3gpp)|audio\/(ogg|mpeg|mp4|aac|amr)|application\/(pdf|msword|vnd\.openxmlformats-officedocument\..+|vnd\.ms-excel|vnd\.ms-powerpoint)|text\/plain)$/;

/** Why a file can't be uploaded, or null if it's fine. */
export function uploadProblem(mime: string, size: number): string | null {
  if (!ALLOWED.test(mime)) return "WhatsApp supports images (JPG, PNG), MP4 video, audio, PDF and Office documents.";
  if (size > MAX_UPLOAD_BYTES) return "Files can be up to 16 MB.";
  if (mime.startsWith("image/") && size > 5 * 1024 * 1024) return "Images can be up to 5 MB.";
  return null;
}

/** A new storage path: <workspace>/<yyyy-mm>/<random>.<ext>. */
export function newPath(workspaceId: string, mime: string, fileName = "") {
  const ext = EXT[mime.split(";")[0]!] || path.extname(fileName).slice(1).replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
  const month = new Date().toISOString().slice(0, 7);
  return `${workspaceId}/${month}/${randomBytes(12).toString("hex")}.${ext}`;
}

export const blobKey = (pathname: string) => BLOB + pathname;

export async function saveFile(workspaceId: string, data: Buffer, mime: string, fileName = "") {
  const key = newPath(workspaceId, mime, fileName);
  if (usesBlob()) {
    await put(key, data, { access: "private", contentType: mime.split(";")[0]!, addRandomSuffix: false });
    return blobKey(key);
  }
  if (process.env.VERCEL) {
    // Vercel's disk is temporary, so a file saved there would vanish.
    throw new HttpError(503, "File storage isn't set up on this server yet. Ask the provider to connect a Vercel Blob store.");
  }
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
  return key;
}

export function resolveKey(key: string) {
  const full = path.resolve(ROOT(), key);
  if (!full.startsWith(ROOT() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export const isBlobKey = (key: string) => key.startsWith(BLOB);

/**
 * Opens a Blob file as a stream, passing a byte-range request through.
 * Returns status (200 or 206), the stream and Blob's length/range headers.
 */
export async function openBlob(key: string, range: string | null) {
  const r = await get(key.slice(BLOB.length), { access: "private", headers: range ? { range } : undefined });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const h = r.headers;
  const status = h.get("content-range") ? 206 : 200;
  return {
    status,
    stream: r.stream,
    size: r.blob.size,
    contentRange: h.get("content-range"),
    contentLength: h.get("content-length"),
  };
}

export async function loadFile(key: string): Promise<Buffer> {
  if (key.startsWith(BLOB)) {
    const r = await get(key.slice(BLOB.length), { access: "private" });
    if (!r || r.statusCode !== 200) throw new Error("File missing");
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  return readFile(resolveKey(key));
}
