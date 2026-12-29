import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { completeSignup, signupConfig } from "@/lib/embeddedSignup";

// Finishes WhatsApp Embedded Signup: the browser sends the one-time code and the IDs Meta gave it.
export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  const cfg = signupConfig();
  if (!cfg) throw new HttpError(400, "Connecting with Facebook isn't set up on this server. Enter the details by hand, or ask support.");
  await rateLimit(`wa-signup:${workspace.id}`, 10, 3600);

  const b = await readBody(req);
  const code = str(b.code, 2000);
  const phoneNumberId = str(b.phoneNumberId, 40);
  const wabaId = str(b.wabaId, 40);
  const businessId = str(b.businessId, 40);
  if (!code) throw new HttpError(400, "Meta didn't send a sign-in code. Please start again.");
  if (!/^\d{5,25}$/.test(phoneNumberId) || !/^\d{5,25}$/.test(wabaId)) throw new HttpError(400, "Meta didn't send the number's details. Please start again.");

  const taken = await prisma.workspace.findFirst({
    where: { waPhoneNumberId: phoneNumberId, NOT: { id: workspace.id } },
    select: { id: true },
  });
  if (taken) throw new HttpError(409, "This number is already connected to another Relay workspace. Disconnect it there first.");

  let r;
  try {
    r = await completeSignup({ code, phoneNumberId, wabaId }, { ...cfg, appSecret: process.env.WHATSAPP_APP_SECRET! });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }

  await prisma.workspace.update({
    where: { id: workspace.id },
    data: {
      waPhoneNumberId: phoneNumberId,
      waBusinessAccountId: wabaId,
      waBusinessId: /^\d{5,25}$/.test(businessId) ? businessId : null,
      waAccessToken: encrypt(r.token),
      waPin: encrypt(r.pin),
      waDisplayNumber: r.displayNumber || workspace.waDisplayNumber,
      waConnectedVia: "signup",
      waAppSecret: null, // the platform's Meta app delivers this number's messages now
      waWebhookVerifiedAt: null,
      waWebhookLastAt: null,
    },
  });
  await audit({
    accountId: account.id,
    workspaceId: workspace.id,
    user,
    action: "whatsapp.connected",
    detail: `Connected ${r.displayNumber || phoneNumberId} with Facebook${r.registered ? "" : " (not registered)"}`,
    req,
  });

  return { displayNumber: r.displayNumber, verifiedName: r.verifiedName, registered: r.registered, warning: r.warning };
});
