// React to a message with an emoji (empty emoji removes the reaction).
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { sendReaction } from "@/lib/messaging";
import { rateLimit } from "@/lib/ratelimit";

export const POST = handler(async (req, { id }) => {
  const { workspace, user } = await requireApi();
  await rateLimit(`react:${user.id}`, 120, 60);
  const msg = await prisma.message.findFirst({ where: { id, workspaceId: workspace.id }, include: { contact: true } });
  if (!msg) throw new HttpError(404, "Message not found.");
  const b = await readBody(req);
  const emoji = str(b.emoji, 16);
  if (emoji && !/\p{Extended_Pictographic}|\p{Emoji_Presentation}/u.test(emoji)) throw new HttpError(400, "Pick an emoji.");
  const saved = await sendReaction(workspace, msg.contact, msg, emoji, user);
  return { teamReaction: saved.teamReaction, teamReactionBy: saved.teamReactionBy };
});
