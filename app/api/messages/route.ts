import { handler, isUniqueError, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { publish } from "@/lib/events";
import { sendMedia, sendTemplate, sendText } from "@/lib/messaging";
import { rateLimit } from "@/lib/ratelimit";
import { logActivity } from "@/lib/activity";
import { readRequestId } from "@/lib/requestId";

export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();
  await rateLimit(`send:${user.id}`, 120, 60);
  const b = await readBody(req);
  const contact = await prisma.contact.findFirst({ where: { id: str(b.contactId, 100), workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Contact not found.");

  // The same request again (double click, retry after a dropped connection): answer with the first one.
  const requestId = readRequestId(b.requestId);
  const earlier = async () => {
    const message = requestId
      ? await prisma.message.findFirst({ where: { workspaceId: workspace.id, requestId, contactId: contact.id } })
      : null;
    return message && { message, error: message.status === "failed" ? message.error : undefined };
  };
  const repeated = await earlier();
  if (repeated) return repeated;
  /** Two copies can arrive together: the database lets one in and the other gets its result. */
  const once = async <T>(send: Promise<T>) => {
    try {
      return { message: await send };
    } catch (e) {
      const first = isUniqueError(e) ? await earlier() : null;
      if (!first) throw e;
      return { first };
    }
  };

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
    const r = await once(
      prisma.message.create({
        data: { workspaceId: workspace.id, contactId: contact.id, direction: "out", kind: "note", status: "note", body: text, senderId: user.id, replyToId: replyTo?.id, requestId },
      })
    );
    if (r.first) return r.first;
    await clearCache(workspace.id, "stats");
    publish({ workspaceId: workspace.id, type: "message", contactId: contact.id });
    return { message: r.message };
  }

  const findMedia = async (id: unknown) => {
    if (!id) return null;
    const m = await prisma.media.findFirst({ where: { id: str(id, 100), workspaceId: workspace.id } });
    if (!m) throw new HttpError(404, "Attachment not found.");
    return m;
  };

  let sending;
  if (b.templateId) {
    const tpl = await prisma.template.findFirst({ where: { id: str(b.templateId, 100), workspaceId: workspace.id } });
    if (!tpl) throw new HttpError(404, "Template not found.");
    const vars = Array.isArray(b.variables) ? b.variables.map((v) => str(v, 1000)) : [];
    sending = sendTemplate(workspace, contact, tpl, vars, { senderId: user.id, requestId, headerMedia: await findMedia(b.headerMediaId) });
  } else if (b.mediaId) {
    sending = sendMedia(workspace, contact, (await findMedia(b.mediaId))!, str(b.text, 1024), { senderId: user.id, requestId, replyTo });
  } else {
    const text = str(b.text, 4096);
    if (!text) throw new HttpError(400, "Message can't be empty.");
    sending = sendText(workspace, contact, text, { senderId: user.id, requestId, replyTo });
  }
  const r = await once(sending);
  if (r.first) return r.first;
  const { message } = r;

  // Replying claims an unassigned conversation.
  if (!contact.assigneeId) {
    await prisma.contact.update({ where: { id: contact.id }, data: { assigneeId: user.id } });
    await clearCache(workspace.id, "stats");
    await logActivity(workspace.id, contact.id, "assigned", user.name, { userId: user.id, name: user.name });
  }
  return { message, error: message.status === "failed" ? message.error : undefined };
});
