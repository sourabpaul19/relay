import { after } from "next/server";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { hashPassword, startSession, validatePassword } from "@/lib/auth";
import { createAccount } from "@/lib/defaults";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { sendWelcomeEmail } from "@/lib/verify";
import { TRIAL_DAYS } from "@/lib/plans";

export const POST = handler(async (req) => {
  await rateLimit(`signup:${clientIp(req)}`, 5, 3600);
  const b = await readBody(req);
  const name = str(b.name, 100);
  const email = str(b.email, 200).toLowerCase();
  const password = validatePassword(b.password);
  const business = str(b.business, 100);
  if (!name || !email || !business) throw new HttpError(400, "Please fill in every field.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  if (b.terms !== "on" && b.terms !== true) throw new HttpError(400, "Please accept the terms to continue.");
  if (await prisma.user.findUnique({ where: { email } })) {
    throw new HttpError(409, "An account with this email already exists. Try signing in.");
  }
  const user = await prisma.user.create({
    data: { name, email, passwordHash: await hashPassword(password) },
  });
  const { account, workspace } = await createAccount(user.id, business);
  await startSession(user.id, workspace.id);
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "account.created", req });
  // After the response, so a slow mail server doesn't hold up sign-up (and Vercel doesn't cut it off).
  after(() => sendWelcomeEmail(user, business, TRIAL_DAYS).catch((e) => console.error("Welcome email failed", e)));
  return { ok: true };
});
