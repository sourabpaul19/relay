// Opens a page in a given workspace. Used by email links, since people can belong to several workspaces.
import { NextResponse } from "next/server";
import { getSession, setWorkspaceCookie } from "@/lib/auth";
import { safePath } from "@/lib/safePath";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = safePath(url.searchParams.get("to"));
  const ws = url.searchParams.get("ws");
  const s = await getSession();
  if (!s) {
    const login = new URL("/login", url);
    login.searchParams.set("next", `/go${url.search}`);
    return NextResponse.redirect(login);
  }
  if (ws && s.memberships.some((m) => m.workspaceId === ws)) await setWorkspaceCookie(ws);
  return NextResponse.redirect(new URL(to, url));
}
