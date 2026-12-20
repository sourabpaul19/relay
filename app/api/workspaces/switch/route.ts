import { handler, readBody, str } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { getSession, setWorkspaceCookie } from "@/lib/auth";

export const POST = handler(async (req) => {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  const id = str((await readBody(req)).id, 100);
  if (!s.memberships.some((m) => m.workspaceId === id)) {
    throw new HttpError(403, "You are not a member of that workspace.");
  }
  await setWorkspaceCookie(id);
  return { ok: true };
});
