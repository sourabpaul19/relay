import { handler, readBody, str } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { getSession, setWorkspaceCookie } from "@/lib/auth";
import { createAccount, createWorkspace } from "@/lib/defaults";
import { assertActive, assertLimit } from "@/lib/limits";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";

// Agencies: one workspace per client business, all billed to the same account.
export const POST = handler(async (req) => {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  const name = str((await readBody(req)).name, 100);
  if (!name) throw new HttpError(400, "Workspace name is required.");

  // Users who own an account add to it; users without one (e.g. removed agents) start a new trial account.
  const account =
    s.account?.ownerId === s.user.id
      ? s.account
      : await prisma.account.findFirst({ where: { ownerId: s.user.id }, orderBy: { createdAt: "asc" } });

  if (!account) {
    const { workspace } = await createAccount(s.user.id, name);
    await setWorkspaceCookie(workspace.id);
    return { id: workspace.id };
  }
  assertActive(account);
  await assertLimit(account, "workspaces");
  const ws = await createWorkspace(account.id, s.user.id, name);
  await setWorkspaceCookie(ws.id);
  await audit({ accountId: account.id, workspaceId: ws.id, user: s.user, action: "workspace.created", detail: name, req });
  return { id: ws.id };
});
