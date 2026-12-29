import { handler, isUniqueError, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { assertActive, assertLimit } from "@/lib/limits";
import { assertTemplateUsable, MEDIA_HEADERS } from "@/lib/messaging";
import { enqueue } from "@/lib/queue";
import { audit } from "@/lib/audit";
import { countVars, tagWhere } from "@/lib/util";
import { readRequestId } from "@/lib/requestId";

// Creates a broadcast and queues it (now, or at scheduledAt). Sending happens in the background worker.
// On Vercel a broadcast sent now runs after the response, within this limit (see lib/queue.ts).
export const maxDuration = 300;

export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  const b = await readBody(req);
  // The same request again (double click, retry after a dropped connection): answer with the first one.
  const requestId = readRequestId(b.requestId);
  const earlier = () => (requestId ? prisma.broadcast.findFirst({ where: { workspaceId: workspace.id, requestId } }) : null);
  const repeated = await earlier();
  if (repeated) return repeated;

  const name = str(b.name, 100);
  const tag = str(b.tag, 40);
  if (!name) throw new HttpError(400, "Give the broadcast a name.");
  const tpl = await prisma.template.findFirst({ where: { id: str(b.templateId, 100), workspaceId: workspace.id } });
  if (!tpl) throw new HttpError(400, "Choose a template.");
  assertTemplateUsable(workspace, tpl);

  const variables = (Array.isArray(b.variables) ? b.variables : []).map((v) => str(v, 500));
  if (variables.length < countVars(tpl.body) || variables.slice(0, countVars(tpl.body)).some((v) => !v)) {
    throw new HttpError(400, "Fill in every template variable.");
  }
  let headerMediaId: string | null = null;
  if (MEDIA_HEADERS.includes(tpl.headerType)) {
    const m = await prisma.media.findFirst({ where: { id: str(b.headerMediaId, 100), workspaceId: workspace.id } });
    if (!m) throw new HttpError(400, `This template needs a ${tpl.headerType.toLowerCase()} header. Upload one.`);
    headerMediaId = m.id;
  }

  let scheduledAt: Date | null = null;
  if (b.scheduledAt) {
    scheduledAt = new Date(str(b.scheduledAt, 40));
    if (isNaN(scheduledAt.getTime())) throw new HttpError(400, "Invalid schedule time.");
    if (scheduledAt.getTime() < Date.now() - 60000) throw new HttpError(400, "The schedule time is in the past.");
    if (scheduledAt.getTime() > Date.now() + 90 * 86400000) throw new HttpError(400, "Schedule within the next 90 days.");
  }

  const total = await prisma.contact.count({
    where: { workspaceId: workspace.id, optedOut: false, ...(tag ? tagWhere(tag) : {}) },
  });
  if (!total) throw new HttpError(400, "No opted-in contacts match this audience.");
  await assertLimit(account, "broadcastsPerMonth", total);

  let broadcast;
  try {
    broadcast = await prisma.broadcast.create({
      data: {
        workspaceId: workspace.id,
        name,
        templateId: tpl.id,
        tag,
        variables: JSON.stringify(variables.slice(0, countVars(tpl.body))),
        headerMediaId,
        status: scheduledAt ? "scheduled" : "queued",
        scheduledAt,
        total,
        createdById: user.id,
        requestId,
      },
    });
  } catch (e) {
    // Two copies arrived together: the database let the other one in.
    const first = isUniqueError(e) ? await earlier() : null;
    if (!first) throw e;
    return first;
  }
  await clearCache(workspace.id, "stats");
  if (!scheduledAt) await enqueue("broadcast.send", { broadcastId: broadcast.id }, { jobId: `broadcast-${broadcast.id}` });
  await audit({
    accountId: account.id,
    workspaceId: workspace.id,
    user,
    action: scheduledAt ? "broadcast.scheduled" : "broadcast.sent",
    detail: `${name}: ${tpl.name} to ${total} contacts${tag ? ` tagged ${tag}` : ""}`,
    req,
  });
  return broadcast;
});
