// Pulls templates and their approval status from Meta.
import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { isLive, listTemplates } from "@/lib/whatsapp";
import { describeWaError } from "@/lib/waErrors";

export const POST = handler(async () => {
  const { workspace } = await requireApi(["owner", "admin"]);
  if (!isLive(workspace)) throw new HttpError(400, "Connect WhatsApp in Settings first.");
  let remote;
  try {
    remote = await listTemplates(workspace);
  } catch (e) {
    throw new HttpError(400, `Couldn't sync from Meta. ${describeWaError(e instanceof Error ? e.message : String(e))}`);
  }
  let synced = 0;
  for (const t of remote) {
    const comp = (type: string) => t.components?.find((c) => c.type === type);
    const body = comp("BODY")?.text;
    if (!body) continue;
    const header = comp("HEADER");
    const headerType = header ? (header.format === "TEXT" ? "TEXT" : header.format ?? "NONE") : "NONE";
    if (!["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(headerType)) continue; // e.g. LOCATION headers
    const buttons = (comp("BUTTONS")?.buttons ?? []).map((b) => ({
      type: b.type,
      text: b.text,
      url: b.url,
      phone: b.phone_number,
    }));
    const data = {
      body,
      status: t.status,
      category: t.category,
      headerType,
      headerText: headerType === "TEXT" ? header?.text ?? "" : "",
      footer: comp("FOOTER")?.text ?? "",
      buttons: JSON.stringify(buttons),
    };
    await prisma.template.upsert({
      where: { workspaceId_name_language: { workspaceId: workspace.id, name: t.name, language: t.language } },
      create: { workspaceId: workspace.id, name: t.name, language: t.language, ...data },
      update: data,
    });
    synced++;
  }
  return { synced };
});
