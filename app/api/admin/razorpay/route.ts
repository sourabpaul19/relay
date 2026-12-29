// Razorpay keys, active mode and testers, for platform admins. Secrets go in but never come back out.
import { handler, readBody, str } from "@/lib/api";
import { adminLog } from "@/lib/admin";
import { requireSuperAdmin } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { checkConfig, stampOlderSubscriptions, switchMode } from "@/lib/razorpayAdmin";
import { isMode, loadRazorpay, modeOfKey, parseTesters, saveSetting, type RzConfig } from "@/lib/razorpaySettings";

// Saves one mode's keys, or the list of testers.
export const PATCH = handler(async (req) => {
  const s = await requireSuperAdmin();
  const b = await readBody(req);

  if (typeof b.testers === "string") {
    const testers = parseTesters(b.testers.slice(0, 5000));
    const bad = testers.find((t) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t));
    if (bad) throw new HttpError(400, `"${bad}" isn't an email address.`);
    await saveSetting("razorpay.testers", testers.join("\n"));
    await adminLog(s.user, { action: "admin.razorpay_saved", targetType: "system", detail: `testers: ${testers.length}` }, req);
    return { message: "Testers saved." };
  }

  const mode = b.mode;
  if (!isMode(mode)) throw new HttpError(400, "Choose test or live.");
  const settings = await loadRazorpay();
  const now = settings[mode];
  const other = settings[mode === "test" ? "live" : "test"];

  const keyId = str(b.keyId, 100);
  if (modeOfKey(keyId) !== mode) throw new HttpError(400, `A ${mode} Key ID starts with rzp_${mode}_.`);
  // A key secret belongs to one key ID; the webhook secret is separate and can stay.
  const keySecret = str(b.keySecret, 200) || (keyId === now.keyId ? now.keySecret : "");
  if (!keySecret) throw new HttpError(400, "Enter the Key secret that goes with this Key ID.");
  const webhookSecret = str(b.webhookSecret, 200) || now.webhookSecret;
  if (webhookSecret && webhookSecret === other.webhookSecret) {
    throw new HttpError(400, "Use a different webhook secret for test and live, so test events can't pass as real payments.");
  }
  const next: RzConfig = { ...now, keyId, keySecret, webhookSecret, unreadable: false };
  const check = await checkConfig(next);
  // Customers are paying with these right now, so don't save something that would stop them.
  if (mode === "live" && settings.active === "live" && check.problems.length) {
    throw new HttpError(400, `Not saved, because live payments would stop working. ${check.problems.join(" ")}`);
  }

  await stampOlderSubscriptions(settings);
  const data = {
    keyId,
    keySecret: encrypt(keySecret),
    webhookSecret: webhookSecret ? encrypt(webhookSecret) : null,
  };
  await prisma.razorpayKeys.upsert({ where: { mode }, create: { mode, ...data }, update: data });
  const changed = [
    keyId !== now.keyId && "key ID",
    keySecret !== now.keySecret && "key secret",
    webhookSecret !== now.webhookSecret && "webhook secret",
  ].filter(Boolean);
  await adminLog(s.user, { action: "admin.razorpay_saved", targetType: "system", targetLabel: `${mode} keys`, detail: changed.join(", ") || "no changes" }, req);
  return { message: `${mode === "live" ? "Live" : "Test"} settings saved.`, check };
});

// Checks one mode with Razorpay, or makes it the active one.
export const POST = handler(async (req) => {
  const s = await requireSuperAdmin();
  const b = await readBody(req);
  const mode = b.mode;
  if (!isMode(mode)) throw new HttpError(400, "Choose test or live.");
  const settings = await loadRazorpay();

  if (b.action === "check") {
    const check = await checkConfig(settings[mode]);
    return { message: check.problems.length ? "Some things need fixing." : "Razorpay accepted these settings.", check };
  }
  if (b.action !== "activate") throw new HttpError(400, "Unknown action.");
  if (mode === "live") {
    const { problems } = await checkConfig(settings.live);
    if (problems.length) throw new HttpError(400, `Can't go live yet. ${problems.join(" ")}`);
  }
  await stampOlderSubscriptions(settings);
  const ended = await switchMode(mode);
  await adminLog(s.user, { action: "admin.razorpay_mode", targetType: "system", targetLabel: `${mode} mode`, detail: ended ? `ended ${ended} test subscription${ended === 1 ? "" : "s"}` : "" }, req);
  return { message: mode === "live" ? "Live mode is on. Customers now pay real money." : "Test mode is on. No real payments are taken." };
});
