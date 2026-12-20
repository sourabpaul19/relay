// Sends the signed-in person a sample follow-up reminder on WhatsApp, from the current workspace's number.
import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { rateLimit } from "@/lib/ratelimit";
import { sendStaffReminder } from "@/lib/staffWhatsApp";

export const POST = handler(async () => {
  const { user, workspace } = await requireApi();
  await rateLimit(`wa-test:${user.id}`, 5, 3600);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, phone: true } });
  if (!me.phone) throw new HttpError(400, "Add your WhatsApp number first.");
  const contact = await prisma.contact.findFirst({ where: { workspaceId: workspace.id }, select: { id: true }, orderBy: { updatedAt: "desc" } });
  try {
    const r = await sendStaffReminder(workspace, me, [
      {
        id: "test",
        title: "Test reminder (you can ignore this)",
        dueAt: new Date(),
        contactId: contact?.id ?? "",
        contactName: "Sample customer",
        workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone },
      },
    ]);
    return r;
  } catch (e) {
    throw new HttpError(502, `WhatsApp didn't accept it: ${(e as Error).message}`);
  }
});
