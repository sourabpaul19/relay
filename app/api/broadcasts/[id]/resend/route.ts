// Sends a finished broadcast again to the people it failed for.
import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireApi } from "@/lib/auth";
import { requeueFailed, resendable } from "@/lib/broadcastResults";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { assertActive, assertLimit } from "@/lib/limits";
import { assertTemplateUsable } from "@/lib/messaging";
import { enqueue } from "@/lib/queue";
import { assertVerified } from "@/lib/verify";
import { isLive } from "@/lib/whatsapp";

export const maxDuration = 300; // on Vercel it sends after the response, like a new broadcast

export const POST = handler(async (req, { id }) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  if (isLive(workspace)) assertVerified(user, "send a broadcast");
  const b = await prisma.broadcast.findFirst({ where: { id, workspaceId: workspace.id }, include: { template: true } });
  if (!b) throw new HttpError(404, "Broadcast not found.");
  if (b.status !== "sent") throw new HttpError(409, "Wait until this broadcast has finished sending.");
  assertTemplateUsable(workspace, b.template);
  const { total, adding } = await resendable(b.id);
  if (!total) throw new HttpError(400, "There's nobody to send this to again.");
  if (adding) await assertLimit(account, "broadcastsPerMonth", adding);
  if (!(await requeueFailed(b.id))) throw new HttpError(409, "This broadcast is already being sent again.");
  await clearCache(workspace.id, "stats");
  await enqueue("broadcast.send", { broadcastId: b.id }, { jobId: `broadcast-${b.id}-${Date.now()}` });
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "broadcast.resent", detail: `${b.name}: again to ${total} failed`, req });
  return { count: total };
});
