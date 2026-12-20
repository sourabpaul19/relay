// Vercel Blob client uploads: issues a short-lived token for one path in the signed-in
// person's workspace (see /api/media). Only types and sizes WhatsApp accepts are allowed.
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { handler, readBody } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, usesBlob } from "@/lib/storage";

export const POST = handler(async (req) => {
  if (!usesBlob()) throw new HttpError(400, "Direct uploads aren't turned on for this server.");
  const body = await readBody<HandleUploadBody>(req);
  if (body.type !== "blob.generate-client-token") throw new HttpError(400, "Unsupported upload request.");
  const { workspace } = await requireApi();
  const result = await handleUpload({
    request: req,
    body,
    onBeforeGenerateToken: async (pathname) => {
      if (!pathname.startsWith(`${workspace.id}/`) || pathname.includes("..")) throw new HttpError(403, "You can't upload there.");
      return {
        allowedContentTypes: UPLOAD_TYPES,
        maximumSizeInBytes: MAX_UPLOAD_BYTES,
        addRandomSuffix: false,
        allowOverwrite: false,
        validUntil: Date.now() + 10 * 60_000,
      };
    },
  });
  return result;
});
