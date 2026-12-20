// Platform admin: support actions on a customer login.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireSuperAdmin } from "@/lib/auth";
import { adminLog, sendPasswordLink } from "@/lib/admin";
import { rateLimit } from "@/lib/ratelimit";

export const POST = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, isSuperAdmin: true, disabledAt: true } });
  if (!user) throw new HttpError(404, "User not found.");
  if (user.isSuperAdmin) throw new HttpError(400, "Manage platform admins on the Admin team page.");
  const action = str((await readBody(req)).action, 30);
  const log = (a: string, detail = "") => adminLog(s.user, { action: a, targetType: "user", targetId: id, targetLabel: user.email, detail }, req);

  switch (action) {
    case "reset_link": {
      await rateLimit(`admin-reset:${id}`, 5, 3600);
      const until = await sendPasswordLink(user, "reset");
      await log("admin.user_reset_link", `valid until ${until.toISOString().slice(0, 16).replace("T", " ")} UTC`);
      return { ok: true, message: `Password link emailed to ${user.email}.` };
    }
    case "sign_out":
      await prisma.user.update({ where: { id }, data: { sessionVersion: { increment: 1 } } });
      await log("admin.user_signed_out");
      return { ok: true, message: `${user.name} is signed out on every device.` };
    case "disable":
      if (user.disabledAt) return { ok: true, message: "That login is already off." };
      await prisma.user.update({ where: { id }, data: { disabledAt: new Date(), sessionVersion: { increment: 1 } } });
      await log("admin.user_disabled");
      return { ok: true, message: `${user.name} can no longer sign in.` };
    case "enable":
      await prisma.user.update({ where: { id }, data: { disabledAt: null } });
      await log("admin.user_enabled");
      return { ok: true, message: `${user.name} can sign in again.` };
    default:
      throw new HttpError(400, "Unknown action.");
  }
});
