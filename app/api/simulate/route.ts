// Sandbox only: pretend a customer sent a WhatsApp message (runs the same pipeline as the webhook).
import { handler, readBody, str } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { handleInbound, handleReaction } from "@/lib/messaging";
import { isLive } from "@/lib/whatsapp";
import { mediaLabel, normalizePhone, validPhone } from "@/lib/util";
import { prisma } from "@/lib/db";

export const POST = handler(async (req) => {
  const { workspace } = await requireApi();
  if (isLive(workspace)) {
    throw new HttpError(400, "The simulator is only available while WhatsApp isn't connected.");
  }
  const b = await readBody(req);
  const phone = normalizePhone(str(b.phone, 30));
  const text = str(b.text, 4000);
  if (!validPhone(phone)) throw new HttpError(400, "Enter a phone number with country code.");

  // The customer reacts to one of the messages in their chat.
  if (b.reactTo) {
    const c = await handleReaction(workspace, { from: phone, messageId: str(b.reactTo, 40), emoji: str(b.emoji, 16) });
    if (!c) throw new HttpError(404, "Message not found in that customer's chat.");
    return { contactId: c.id };
  }

  // Optional file the "customer" sends (uploaded first through /api/media).
  const media = b.mediaId ? await prisma.media.findFirst({ where: { id: str(b.mediaId, 100), workspaceId: workspace.id } }) : null;
  if (b.mediaId && !media) throw new HttpError(404, "Attachment not found.");
  if (!text && !media) throw new HttpError(400, "Message text is required.");
  const contact = await handleInbound(workspace, {
    from: phone,
    name: str(b.name, 100),
    body: (media?.kind === "voice" ? "" : text) || mediaLabel(media!.kind, media!.fileName),
    kind: media ? "media" : "text",
    storedMediaId: media?.id,
    replyToId: b.replyToId ? str(b.replyToId, 40) : undefined,
    buttonPayload: b.buttonPayload ? str(b.buttonPayload, 120) : undefined,
  });
  return { contactId: contact?.id };
});
