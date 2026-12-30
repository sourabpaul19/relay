import { handler, isUniqueError, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { assertActive, assertLimit } from "@/lib/limits";
import { audienceLabels, audienceWhere, EVERYONE, readAudience } from "@/lib/audience";
import { readContent } from "@/lib/broadcastContent";
import { enqueue } from "@/lib/queue";
import { assertVerified } from "@/lib/verify";
import { isLive } from "@/lib/whatsapp";
import { audit } from "@/lib/audit";
import { readRequestId } from "@/lib/requestId";

// Creates a broadcast and queues it (now, or at scheduledAt). Sending happens in the background worker.
// On Vercel a broadcast sent now runs after the response, within this limit (see lib/queue.ts).
export const maxDuration = 300;

export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  if (isLive(workspace)) assertVerified(user, "send a broadcast"); // sandbox broadcasts reach nobody
  const b = await readBody(req);
  // The same request again (double click, retry after a dropped connection): answer with the first one.
  const requestId = readRequestId(b.requestId);
  const earlier = () => (requestId ? prisma.broadcast.findFirst({ where: { workspaceId: workspace.id, requestId } }) : null);
  const repeated = await earlier();
  if (repeated) return repeated;

  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, "Give the broadcast a name.");
  const { tpl, variables, headerMedia } = await readContent(workspace, b);
  // Tabs opened before audiences existed only send a tag.
  const tag = str(b.tag, 40);
  const audience = readAudience(b.audience ?? { ...EVERYONE, tags: tag ? [tag] : [] });
  const stages = audience.stage
    ? await prisma.stage.findMany({ where: { id: audience.stage, workspaceId: workspace.id }, select: { id: true, name: true } })
    : [];
  if (audience.stage && !stages.length) throw new HttpError(400, "That pipeline stage no longer exists. Choose the audience again.");

  let scheduledAt: Date | null = null;
  if (b.scheduledAt) {
    scheduledAt = new Date(str(b.scheduledAt, 40));
    if (isNaN(scheduledAt.getTime())) throw new HttpError(400, "Invalid schedule time.");
    if (scheduledAt.getTime() < Date.now() - 60000) throw new HttpError(400, "The schedule time is in the past.");
    if (scheduledAt.getTime() > Date.now() + 90 * 86400000) throw new HttpError(400, "Schedule within the next 90 days.");
  }

  const total = await prisma.contact.count({ where: audienceWhere(workspace.id, audience) });
  if (!total) throw new HttpError(400, "No opted-in contacts match this audience.");
  await assertLimit(account, "broadcastsPerMonth", total);

  let broadcast;
  try {
    broadcast = await prisma.broadcast.create({
      data: {
        workspaceId: workspace.id,
        name,
        templateId: tpl.id,
        tag: audience.tags[0] ?? "",
        audience: JSON.stringify(audience),
        variables: JSON.stringify(variables),
        headerMediaId: headerMedia?.id,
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
    detail: `${name}: ${tpl.name} to ${total} contacts (${audienceLabels(audience, stages).join(", ") || "everyone"})`,
    req,
  });
  return broadcast;
});
