import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { getPlan } from "@/lib/plans";
import { audit } from "@/lib/audit";

// Account name + white-label branding (Agency plan).
export const PATCH = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  const b = await readBody(req);
  const data: { name?: string; brandName?: string | null; brandColor?: string | null } = {};
  if ("name" in b) {
    data.name = str(b.name, 100);
    if (!data.name) throw new HttpError(400, "Account name can't be empty.");
  }
  if ("brandName" in b || "brandColor" in b) {
    if (!getPlan(account.plan).whiteLabel) throw new HttpError(402, "White-label branding is part of the Agency plan.");
    data.brandName = str(b.brandName, 40) || null;
    const c = str(b.brandColor, 7);
    data.brandColor = /^#[0-9a-f]{6}$/i.test(c) ? c : null;
  }
  await prisma.account.update({ where: { id: account.id }, data });
  await audit({ accountId: account.id, user, action: "account.updated", req });
  return { ok: true };
});
