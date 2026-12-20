// The signed-in person's own notification preferences.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { DIGEST_HOUR } from "@/lib/reminderEmails";
import { normalizePhone, validPhone } from "@/lib/util";

async function me() {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  return s.user;
}

const select = { email: true, emailReminders: true, emailDigest: true, phone: true, whatsappReminders: true, whatsappDigest: true } as const;

export const GET = handler(async () => {
  const u = await me();
  const prefs = await prisma.user.findUniqueOrThrow({ where: { id: u.id }, select });
  return { ...prefs, digestHour: DIGEST_HOUR, emailConfigured: !!process.env.SMTP_URL };
});

export const PATCH = handler(async (req) => {
  const u = await me();
  const b = await readBody(req);
  const data: { emailReminders?: boolean; emailDigest?: boolean; whatsappReminders?: boolean; whatsappDigest?: boolean; phone?: string } = {};
  if (typeof b.emailReminders === "boolean") data.emailReminders = b.emailReminders;
  if (typeof b.emailDigest === "boolean") data.emailDigest = b.emailDigest;
  if ("phone" in b) {
    const p = normalizePhone(str(b.phone, 30));
    if (p && !validPhone(p)) throw new HttpError(400, "Enter your WhatsApp number with country code, e.g. +91 98765 43210.");
    data.phone = p;
    if (!p) {
      data.whatsappReminders = false;
      data.whatsappDigest = false;
    }
  }
  for (const key of ["whatsappReminders", "whatsappDigest"] as const) {
    if (typeof b[key] !== "boolean") continue;
    const phone = data.phone ?? (await prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { phone: true } })).phone;
    if (b[key] && !phone) throw new HttpError(400, "Add your WhatsApp number first.");
    data[key] = b[key] as boolean;
  }
  return prisma.user.update({ where: { id: u.id }, data, select });
});
