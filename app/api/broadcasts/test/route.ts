// "Send test to me": one copy of the message to the sender's own number. It isn't added to a chat.
import { handler, readBody, str } from "@/lib/api";
import { requireApi } from "@/lib/auth";
import { readContent } from "@/lib/broadcastContent";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { assertActive } from "@/lib/limits";
import { sendTemplateCopy } from "@/lib/messaging";
import { rateLimit } from "@/lib/ratelimit";
import { fmtPhone, normalizePhone, validPhone } from "@/lib/util";
import { assertVerified } from "@/lib/verify";
import { describeWaError } from "@/lib/waErrors";
import { isLive } from "@/lib/whatsapp";

export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  const live = isLive(workspace);
  if (live) assertVerified(user, "send a test");
  const b = await readBody(req);
  const phone = normalizePhone(str(b.phone, 30));
  if (!validPhone(phone)) throw new HttpError(400, "Enter your WhatsApp number with country code, e.g. +91 98765 43210.");
  const { tpl, variables, headerMedia } = await readContent(workspace, b);
  const optedOut = await prisma.contact.findFirst({ where: { workspaceId: workspace.id, phone, optedOut: true }, select: { id: true } });
  if (optedOut) throw new HttpError(400, "This number has opted out of your messages. Send START from it first.");
  await rateLimit(`broadcast-test:${user.id}`, 10, 3600);
  const me = { name: user.name, company: workspace.name, email: user.email, phone };
  try {
    await sendTemplateCopy(workspace, me, tpl, variables, headerMedia);
  } catch (e) {
    throw new HttpError(502, describeWaError(e instanceof Error ? e.message : String(e)));
  }
  return { sandbox: !live, phone: fmtPhone(phone) };
});
