import { handler, readBody, str } from "@/lib/api";
import type { Prisma } from "@/lib/generated/prisma/client";
import { notify } from "@/lib/activity";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { isAdmin, requireApi } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { publish } from "@/lib/events";
import { cleanTag } from "@/lib/util";
import { contactWhere, readFilters } from "@/lib/contactFilters";

const MAX = 50_000;
const ACTIONS = ["addTag", "removeTag", "assign", "stage", "status", "optOut", "optIn", "delete"] as const;
type Action = (typeof ACTIONS)[number];

/**
 * Bulk contact actions. Body: { action, value?, ids?: string[] } or { action, value?, filter: "<query string>" }
 * to act on every contact matching the Contacts page filters.
 */
export const POST = handler(async (req) => {
  const { workspace, account, user, membership } = await requireApi();
  const b = await readBody(req);
  const action = str(b.action) as Action;
  if (!ACTIONS.includes(action)) throw new HttpError(400, "Unknown bulk action.");
  if ((action === "delete" || action === "optIn") && !isAdmin(membership.role)) {
    throw new HttpError(403, "Only owners and admins can do that.");
  }

  // Resolve the target rows, always scoped to this workspace.
  let ids: string[];
  if (Array.isArray(b.ids)) {
    const wanted = b.ids.map((x) => str(x, 40)).filter(Boolean).slice(0, MAX);
    ids = (await prisma.contact.findMany({ where: { workspaceId: workspace.id, id: { in: wanted } }, select: { id: true } })).map((c) => c.id);
  } else if (typeof b.filter === "string") {
    const where = contactWhere(workspace.id, readFilters(new URLSearchParams(b.filter)));
    ids = (await prisma.contact.findMany({ where, select: { id: true }, take: MAX })).map((c) => c.id);
  } else throw new HttpError(400, "Choose contacts first.");
  if (!ids.length) return { updated: 0 };

  const value = str(b.value, 60);
  let updated = 0;
  // Runs right after each change: forget cached numbers, then add history entries for the contacts
  // that actually changed.
  const actor = { userId: user.id, actor: user.name, workspaceId: workspace.id };
  const history = async (changed: string[], type: string, detail: string) => {
    await clearCache(workspace.id, "contacts");
    for (let i = 0; i < changed.length; i += 5000) {
      await prisma.activity.createMany({
        data: changed.slice(i, i + 5000).map((contactId) => ({ ...actor, contactId, type, detail })),
      });
    }
  };
  // A nullable column differs from value v when it is null (and v isn't) or holds something else.
  const differs = (field: "assigneeId" | "stageId", v: string | null): Prisma.ContactWhereInput =>
    v === null ? { [field]: { not: null } } : { OR: [{ [field]: null }, { [field]: { not: v } }] };
  const changedIds = (where: Prisma.ContactWhereInput) =>
    prisma.contact.findMany({ where: { id: { in: ids }, ...where }, select: { id: true } }).then((r) => r.map((c) => c.id));
  switch (action) {
    case "addTag":
    case "removeTag": {
      const tag = cleanTag(value);
      if (!tag) throw new HttpError(400, "Enter a tag.");
      const rows =
        action === "addTag"
          ? await prisma.$queryRaw<{ id: string }[]>`UPDATE "Contact" SET "tags" = "tags" || ${tag + ","}, "updatedAt" = now()
              WHERE "id" = ANY(${ids}) AND position(${"," + tag + ","} in "tags") = 0 RETURNING "id"`
          : await prisma.$queryRaw<{ id: string }[]>`UPDATE "Contact" SET "tags" = replace("tags", ${"," + tag + ","}, ','), "updatedAt" = now()
              WHERE "id" = ANY(${ids}) AND position(${"," + tag + ","} in "tags") > 0 RETURNING "id"`;
      updated = rows.length;
      await history(rows.map((r) => r.id), action === "addTag" ? "tag_added" : "tag_removed", tag);
      break;
    }
    case "assign": {
      let assigneeId: string | null = null;
      if (value && value !== "none") {
        const m = await prisma.membership.findFirst({ where: { workspaceId: workspace.id, userId: value } });
        if (!m) throw new HttpError(400, "That person isn't on this workspace.");
        assigneeId = m.userId;
      }
      const changed = await changedIds(differs("assigneeId", assigneeId));
      updated = (await prisma.contact.updateMany({ where: { id: { in: changed } }, data: { assigneeId } })).count;
      const who = assigneeId ? (await prisma.user.findUnique({ where: { id: assigneeId }, select: { name: true } }))?.name ?? "" : "Unassigned";
      await history(changed, "assigned", who);
      if (assigneeId && assigneeId !== user.id && changed.length) {
        await notify(
          workspace.id,
          assigneeId,
          "assigned",
          `${user.name} assigned ${changed.length === 1 ? "a conversation" : `${changed.length} conversations`} to you`,
          "",
          changed.length === 1 ? `/inbox?c=${changed[0]}` : "/inbox?f=mine"
        );
      }
      break;
    }
    case "stage": {
      let stageId: string | null = null;
      if (value && value !== "none") {
        const s = await prisma.stage.findFirst({ where: { workspaceId: workspace.id, id: value } });
        if (!s) throw new HttpError(400, "Unknown stage.");
        stageId = s.id;
      }
      const changed = await changedIds(differs("stageId", stageId));
      updated = (await prisma.contact.updateMany({ where: { id: { in: changed } }, data: { stageId } })).count;
      const name = stageId ? (await prisma.stage.findUnique({ where: { id: stageId }, select: { name: true } }))?.name ?? "" : "No stage";
      await history(changed, "stage", name);
      break;
    }
    case "status":
      if (!["open", "pending", "closed"].includes(value)) throw new HttpError(400, "Bad status.");
      {
        const changed = await changedIds({ NOT: { status: value } });
        updated = (await prisma.contact.updateMany({ where: { id: { in: changed } }, data: { status: value } })).count;
        await history(changed, "status", value);
      }
      break;
    case "optOut":
    case "optIn":
      {
        const changed = await changedIds({ optedOut: action !== "optOut" });
        updated = (await prisma.contact.updateMany({ where: { id: { in: changed } }, data: { optedOut: action === "optOut" } })).count;
        await history(changed, action === "optOut" ? "opted_out" : "opted_in", "");
      }
      break;
    case "delete":
      updated = (await prisma.contact.deleteMany({ where: { id: { in: ids } } })).count;
      await clearCache(workspace.id, "contacts");
      break;
  }

  if (action === "delete" || action === "optIn" || updated > 100) {
    await audit({
      accountId: account.id,
      workspaceId: workspace.id,
      user,
      action: `contacts.bulk.${action}`,
      detail: `${updated} contacts${value ? ` · ${value}` : ""}`,
      req,
    });
  }
  publish({ workspaceId: workspace.id, type: "conversation" });
  return { updated };
});
