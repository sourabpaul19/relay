import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { str } from "@/lib/api";
import { cleanTag } from "@/lib/util";

const TRIGGERS = ["keyword", "first_message", "away"];

/** Validates automation fields from a request body. `full` = creating (all required fields checked). */
export async function automationData(workspaceId: string, b: Record<string, unknown>, full: boolean) {
  const d: Record<string, unknown> = {};
  if (full || "name" in b) {
    d.name = str(b.name, 100);
    if (!d.name) throw new HttpError(400, "Name is required.");
  }
  if (full || "trigger" in b) {
    if (!TRIGGERS.includes(str(b.trigger))) throw new HttpError(400, "Choose a trigger.");
    d.trigger = str(b.trigger);
  }
  if ("keywords" in b) d.keywords = str(b.keywords, 500);
  if ("matchType" in b) d.matchType = b.matchType === "exact" ? "exact" : "contains";
  if ("replyText" in b) d.replyText = str(b.replyText, 4000);
  if ("addTag" in b) d.addTag = cleanTag(str(b.addTag, 40));
  if ("enabled" in b) d.enabled = b.enabled === true;
  if ("followUpHours" in b) {
    const h = Number(b.followUpHours);
    d.followUpHours = Number.isFinite(h) && h > 0 ? Math.min(Math.round(h), 24 * 90) : null;
  }
  if ("followUpTitle" in b) d.followUpTitle = str(b.followUpTitle, 200);
  if ("stageId" in b) {
    d.stageId = null;
    if (b.stageId) {
      const s = await prisma.stage.findFirst({ where: { id: str(b.stageId), workspaceId } });
      if (!s) throw new HttpError(400, "Unknown stage.");
      d.stageId = s.id;
    }
  }
  if ("assignToId" in b) {
    d.assignToId = null;
    if (b.assignToId === "round_robin") {
      d.assignToId = "round_robin";
    } else if (b.assignToId) {
      const m = await prisma.membership.findFirst({ where: { userId: str(b.assignToId), workspaceId } });
      if (!m) throw new HttpError(400, "That person isn't on this workspace.");
      d.assignToId = m.userId;
    }
  }
  if (full) {
    if (d.trigger === "keyword" && !d.keywords) throw new HttpError(400, "Add at least one keyword.");
    if (!d.replyText && !d.addTag && !d.stageId && !d.assignToId && !d.followUpHours) {
      throw new HttpError(400, "Pick at least one action (reply, tag, stage, assignment or follow-up).");
    }
  }
  return d;
}
