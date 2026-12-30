// Sends the signed-in person a new confirmation link.
import { handler } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { rateLimit } from "@/lib/ratelimit";
import { sendVerifyEmail } from "@/lib/verify";

export const POST = handler(async () => {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  if (s.user.emailVerified) return { ok: true, message: "Your email is already confirmed." };
  await rateLimit(`verify-send:${s.user.id}`, 3, 3600);
  if (!(await sendVerifyEmail(s.user))) {
    throw new HttpError(502, "We couldn't send the email just now. Please try again in a few minutes.");
  }
  return { ok: true, message: `Sent to ${s.user.email}. Check your spam folder too.` };
});
