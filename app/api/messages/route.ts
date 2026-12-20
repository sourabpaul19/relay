import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { publish } from "@/lib/events";
import { sendMedia, sendTemplate, sendText } from "@/lib/messaging";
import { rateLimit } from "@/lib/ratelimit";
import { logActivity } from "@/lib/activity";

export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();
  await rateLimit(`send:${user.id}`, 120, 60);
  const b = await readBody(req);
  const contact = await prisma.contact.findFirst({ where: { id: str(b.contactId, 100), workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Contact not found.");

  // Quoting a message from this chat ("reply to").
  const replyTo = b.replyToId
    ? await prisma.message.findFirst({ where: { id: str(b.replyToId, 40), contactId: contact.id }, select: { id: true, waMessageId: true, kind: true } })
    : null;
  if (b.replyToId && !replyTo) throw new HttpError(404, "The message you're replying to was not found.");
  if (replyTo?.kind === "note" && b.note !== true) throw new HttpError(400, "Internal notes can only be quoted in another note.");

  // Internal note: visible to the team only, never sent to WhatsApp.
  if (b.note === true) {
    const text = str(b.text, 4000);
    if (!text) throw new HttpError(400, "Note can't be empty.");
    const message = await prisma.message.create({
      data: { workspaceId: workspace.id, contactId: contact.id, direction: "out", kind: "note", status: "note", body: text, senderId: user.id, replyToId: replyTo?.id },
    });
    publish({ workspaceId: workspace.id, type: "message", contactId: contact.id });
    return { message };
  }

  const findMedia = async (id: unknown) => {
    if (!id) return null;
    const m = await prisma.media.findFirst({ where: { id: str(id, 100), workspaceId: workspace.id } });
    if (!m) throw new HttpError(404, "Attachment not found.");
    return m;
  };

  let message;
  if (b.templateId) {
    const tpl = await prisma.template.findFirst({ where: { id: str(b.templateId, 100), workspaceId: workspace.id } });
    if (!tpl) throw new HttpError(404, "Template not found.");
    const vars = Array.isArray(b.variables) ? b.variables.map((v) => str(v, 1000)) : [];
    message = await sendTemplate(workspace, contact, tpl, vars, { senderId: user.id, headerMedia: await findMedia(b.headerMediaId) });
  } else if (b.mediaId) {
    message = await sendMedia(workspace, contact, (await findMedia(b.mediaId))!, str(b.text, 1024), { senderId: user.id, replyTo });
  } else {
    const text = str(b.text, 4096);
    if (!text) throw new HttpError(400, "Message can't be empty.");
    message = await sendText(workspace, contact, text, { senderId: user.id, replyTo });
  }

  // Replying claims an unassigned conversation.
  if (!contact.assigneeId) {
    await prisma.contact.update({ where: { id: contact.id }, data: { assigneeId: user.id } });
    await logActivity(workspace.id, contact.id, "assigned", user.name, { userId: user.id, name: user.name });
  }
  return { message, error: message.status === "failed" ? message.error : undefined };
});
