// Upload a file for sending in chat or as a template header.
// - Disk storage (Docker, local): multipart form, field "file"; field "voice" = "1" marks a recorded
//   voice note (must be OGG/Opus), sent as a WhatsApp voice message.
// - Vercel Blob (BLOB_READ_WRITE_TOKEN set): Vercel limits request bodies to about 4.5 MB, so the
//   browser sends the file straight to Blob in three steps:
//     1. POST JSON {step:"prepare", mime, size, fileName} → {pathname}
//     2. upload to that pathname via /api/media/upload (Blob client upload)
//     3. POST JSON {step:"finish", pathname, fileName, voice} → the media record
// GET tells the browser which way to upload.
import { head } from "@vercel/blob";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { blobKey, kindForMime, newPath, uploadProblem, usesBlob, saveFile } from "@/lib/storage";
import { rateLimit } from "@/lib/ratelimit";

const cleanName = (n: string) => n.replace(/[^\w.\- ()]/g, "_").slice(0, 120);
const cleanMime = (m: string) => (m || "application/octet-stream").toLowerCase().split(";")[0]!.trim();

export const GET = handler(async () => {
  await requireApi();
  return { direct: usesBlob() };
});

export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();

  if ((req.headers.get("content-type") || "").includes("application/json")) {
    if (!usesBlob()) throw new HttpError(400, "Direct uploads aren't turned on for this server.");
    const b = await readBody<{ step?: string; mime?: string; size?: number; fileName?: string; pathname?: string; voice?: boolean }>(req);
    if (b.step === "prepare") {
      await rateLimit(`upload:${user.id}`, 60, 600);
      const mime = cleanMime(str(b.mime, 200));
      const problem = uploadProblem(mime, Number(b.size) || 0);
      if (problem) throw new HttpError(415, problem);
      return { pathname: newPath(workspace.id, mime, str(b.fileName, 200)) };
    }
    if (b.step === "finish") {
      const pathname = str(b.pathname, 300);
      if (!pathname.startsWith(`${workspace.id}/`) || pathname.includes("..")) throw new HttpError(400, "Invalid upload.");
      const info = await head(pathname).catch(() => null);
      if (!info) throw new HttpError(400, "The upload didn't arrive. Please try again.");
      const mime = cleanMime(info.contentType);
      const problem = uploadProblem(mime, info.size);
      if (problem) throw new HttpError(415, problem);
      const name = cleanName(str(b.fileName, 200));
      const storageKey = blobKey(pathname);
      const existing = await prisma.media.findFirst({ where: { workspaceId: workspace.id, storageKey } });
      if (existing) throw new HttpError(409, "That upload is already saved.");
      const voice = !!b.voice && mime === "audio/ogg";
      const media = await prisma.media.create({
        data: { workspaceId: workspace.id, kind: voice ? "voice" : kindForMime(mime), mimeType: mime, fileName: name, size: info.size, storageKey },
      });
      return { id: media.id, kind: media.kind, fileName: media.fileName, mimeType: mime, size: media.size };
    }
    throw new HttpError(400, "Unknown upload step.");
  }

  await rateLimit(`upload:${user.id}`, 60, 600);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file uploaded.");
  const mime = cleanMime(file.type);
  const problem = uploadProblem(mime, file.size);
  if (problem) throw new HttpError(file.size > 5 * 1024 * 1024 ? 413 : 415, problem);

  const data = Buffer.from(await file.arrayBuffer());
  const name = cleanName(file.name);
  const storageKey = await saveFile(workspace.id, data, mime, name);
  const voice = form?.get("voice") === "1" && mime === "audio/ogg";
  const media = await prisma.media.create({
    data: { workspaceId: workspace.id, kind: voice ? "voice" : kindForMime(mime), mimeType: mime, fileName: name, size: data.length, storageKey },
  });
  return { id: media.id, kind: media.kind, fileName: media.fileName, mimeType: mime, size: media.size };
});
