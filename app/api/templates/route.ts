import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { createTemplate, isLive, type TemplateButton } from "@/lib/whatsapp";
import { countVars } from "@/lib/util";
import { describeWaError } from "@/lib/waErrors";

const CATEGORIES = ["MARKETING", "UTILITY", "AUTHENTICATION"];
const HEADERS = ["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"];

function parseButtons(v: unknown): TemplateButton[] {
  if (!Array.isArray(v)) return [];
  const out: TemplateButton[] = [];
  for (const raw of v.slice(0, 10)) {
    const b = raw as Record<string, unknown>;
    const text = str(b.text, 25);
    if (!text) continue;
    if (b.type === "URL") {
      const url = str(b.url, 2000);
      if (!/^https:\/\//.test(url)) throw new HttpError(400, `Button "${text}" needs an https:// link.`);
      out.push({ type: "URL", text, url });
    } else if (b.type === "PHONE_NUMBER") {
      const phone = str(b.phone, 20);
      if (!/^\+\d{8,15}$/.test(phone)) throw new HttpError(400, `Button "${text}" needs a phone number like +919812345678.`);
      out.push({ type: "PHONE_NUMBER", text, phone });
    } else out.push({ type: "QUICK_REPLY", text });
  }
  if (out.filter((b) => b.type === "URL").length > 2) throw new HttpError(400, "At most 2 link buttons.");
  if (out.filter((b) => b.type === "PHONE_NUMBER").length > 1) throw new HttpError(400, "At most 1 call button.");
  return out;
}

export const POST = handler(async (req) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const b = await readBody(req);
  const name = str(b.name, 512).toLowerCase();
  const body = str(b.body, 1024);
  const language = str(b.language, 10) || "en_US";
  const category = CATEGORIES.includes(str(b.category)) ? str(b.category) : "MARKETING";
  const headerType = HEADERS.includes(str(b.headerType)) ? str(b.headerType) : "NONE";
  const headerText = headerType === "TEXT" ? str(b.headerText, 60) : "";
  const footer = str(b.footer, 60);
  const buttons = parseButtons(b.buttons);
  if (!/^[a-z0-9_]+$/.test(name)) throw new HttpError(400, "Name may only use lowercase letters, numbers and underscores.");
  if (!body) throw new HttpError(400, "Template text is required.");
  if (headerType === "TEXT" && !headerText) throw new HttpError(400, "Enter the header text.");

  let status = "LOCAL";
  if (b.submit === true) {
    if (!isLive(workspace)) throw new HttpError(400, "Connect WhatsApp in Settings to submit templates to Meta.");
    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(headerType)) {
      throw new HttpError(400, "Create media-header templates in WhatsApp Manager, then use Sync from Meta.");
    }
    try {
      status = await createTemplate(workspace, { name, language, category, body, headerText, footer, buttons }, countVars(body));
    } catch (e) {
      throw new HttpError(400, `Meta rejected the template. ${describeWaError(e instanceof Error ? e.message : String(e))}`);
    }
  }
  return prisma.template.create({
    data: {
      workspaceId: workspace.id,
      name,
      language,
      category,
      body,
      headerType,
      headerText,
      footer,
      buttons: JSON.stringify(buttons),
      status,
    },
  });
});
