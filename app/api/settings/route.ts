import { handler, isUniqueError, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { subscribeApp } from "@/lib/whatsapp";
import { describeWaError } from "@/lib/waErrors";
import { parseOffsets, skipPassedOffsets } from "@/lib/appointments";

export const PATCH = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  const b = await readBody(req);
  const data: Record<string, string | number | boolean | null> = {};

  if (b.disconnect === true) {
    Object.assign(data, {
      waPhoneNumberId: null,
      waBusinessAccountId: null,
      waAccessToken: null,
      waDisplayNumber: null,
      waPin: null,
      waBusinessId: null,
      waConnectedVia: null,
      waAppSecret: null,
      waWebhookVerifiedAt: null,
      waWebhookLastAt: null,
    });
  }
  if ("name" in b) {
    const name = str(b.name, 100);
    if (!name) throw new HttpError(400, "Workspace name can't be empty.");
    data.name = name;
  }
  if ("timezone" in b) {
    const tz = str(b.timezone, 60) || "UTC";
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
    } catch {
      throw new HttpError(400, `Unknown timezone "${tz}".`);
    }
    data.timezone = tz;
  }
  for (const k of ["hoursStart", "hoursEnd"] as const) {
    if (k in b) {
      const n = Number(b[k]);
      if (!Number.isInteger(n) || n < 0 || n > 24) throw new HttpError(400, "Hours must be 0 to 24.");
      data[k] = n;
    }
  }
  if ("workingDays" in b) {
    data.workingDays = str(b.workingDays, 20)
      .split(",")
      .filter((d) => /^[0-6]$/.test(d))
      .join(",");
  }
  if ("waPhoneNumberId" in b) data.waPhoneNumberId = str(b.waPhoneNumberId, 40) || null;
  if ("waBusinessAccountId" in b) data.waBusinessAccountId = str(b.waBusinessAccountId, 40) || null;
  if ("waDisplayNumber" in b) data.waDisplayNumber = str(b.waDisplayNumber, 40) || null;
  if ("staffTemplateId" in b) {
    const id = str(b.staffTemplateId, 40);
    if (id) {
      const t = await prisma.template.findFirst({ where: { id, workspaceId: workspace.id }, select: { headerType: true } });
      if (!t) throw new HttpError(404, "Template not found.");
      if (!["NONE", "TEXT"].includes(t.headerType)) throw new HttpError(400, "Pick a template without a photo, video or document header.");
    }
    data.staffTemplateId = id || null;
  }
  for (const k of ["apptTemplateId", "apptUpdateTemplateId"] as const) {
    if (!(k in b)) continue;
    const id = str(b[k], 40);
    if (id) {
      const t = await prisma.template.findFirst({ where: { id, workspaceId: workspace.id }, select: { headerType: true } });
      if (!t) throw new HttpError(404, "Template not found.");
      if (!["NONE", "TEXT"].includes(t.headerType)) throw new HttpError(400, "Pick a template without a photo, video or document header.");
    }
    data[k] = id || null;
  }
  if (typeof b.apptRemindersOn === "boolean") data.apptRemindersOn = b.apptRemindersOn;
  if (typeof b.apptUpdatesOn === "boolean") data.apptUpdatesOn = b.apptUpdatesOn;
  if ("apptReminderOffsets" in b) {
    const offsets = parseOffsets(Array.isArray(b.apptReminderOffsets) ? b.apptReminderOffsets.join(",") : str(b.apptReminderOffsets, 100));
    if (!offsets.length) throw new HttpError(400, "Pick at least one reminder time.");
    if (offsets.length > 3) throw new HttpError(400, "Pick up to 3 reminder times.");
    data.apptReminderOffsets = offsets.join(",");
  }
  // Only overwrite the token when a new one is supplied.
  if (typeof b.waAccessToken === "string" && b.waAccessToken.trim()) {
    data.waAccessToken = encrypt(b.waAccessToken.trim());
  }
  if (typeof b.waAppSecret === "string" && b.waAppSecret.trim()) {
    const secret = b.waAppSecret.trim();
    if (!/^[0-9a-f]{32}$/i.test(secret)) {
      throw new HttpError(400, "That doesn't look like a Meta app secret. It's 32 letters and numbers, under App settings → Basic → App secret.");
    }
    data.waAppSecret = encrypt(secret);
  }

  // Typing IDs or a token in by hand makes this a manual connection.
  if (b.disconnect !== true && ((data.waPhoneNumberId !== undefined && data.waPhoneNumberId !== workspace.waPhoneNumberId) || data.waAccessToken !== undefined)) {
    data.waConnectedVia = "manual";
  }

  // Before the new times take effect, so the scheduler never sees them as overdue.
  if (data.apptRemindersOn === true || data.apptReminderOffsets !== undefined) {
    const had = workspace.apptRemindersOn ? parseOffsets(workspace.apptReminderOffsets) : [];
    const added = parseOffsets(String(data.apptReminderOffsets ?? workspace.apptReminderOffsets)).filter((o) => !had.includes(o));
    if (added.length) await skipPassedOffsets(workspace.id, added);
  }

  let saved;
  try {
    saved = await prisma.workspace.update({ where: { id: workspace.id }, data });
  } catch (e) {
    if (isUniqueError(e)) {
      throw new HttpError(409, "That phone number ID is already connected to another workspace.");
    }
    throw e;
  }
  const changed = Object.keys(data).filter((k) => k !== "waAccessToken" || data[k]);
  await audit({
    accountId: account.id,
    workspaceId: workspace.id,
    user,
    action: b.disconnect === true ? "whatsapp.disconnected" : "settings.updated",
    detail: changed.join(", "),
    req,
  });

  // Meta only sends a WhatsApp account's messages to apps subscribed to it, so do that step for them.
  let warning = "";
  const newConnection = !!data.waAccessToken || (!!data.waBusinessAccountId && data.waBusinessAccountId !== workspace.waBusinessAccountId);
  if (newConnection && saved.waAccessToken && saved.waBusinessAccountId) {
    try {
      await subscribeApp(saved);
    } catch (e) {
      warning = `Saved, but Meta didn't turn on incoming messages for this WhatsApp account. ${describeWaError(e instanceof Error ? e.message : String(e))}`;
    }
  }
  return { ok: true, warning };
});
