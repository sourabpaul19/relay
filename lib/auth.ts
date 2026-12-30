import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { ADMIN_COOKIE, SESSION_COOKIE, WS_COOKIE, signSession, readSession } from "./token";
import { HttpError } from "./errors";

const cookieOpts = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && !process.env.INSECURE_COOKIES,
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
};

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);

export function validatePassword(p: unknown): string {
  if (typeof p !== "string" || p.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (p.length > 200) throw new HttpError(400, "Password is too long.");
  return p;
}

/** Random URL-safe token + its SHA-256 hash (only the hash is stored). */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function startSession(userId: string, workspaceId?: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true } });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession(userId, user.sessionVersion), cookieOpts);
  if (workspaceId) jar.set(WS_COOKIE, workspaceId, cookieOpts);
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
}

export async function setWorkspaceCookie(workspaceId: string) {
  (await cookies()).set(WS_COOKIE, workspaceId, cookieOpts);
}

/** Platform admin sign-in: its own cookie, a shorter life, and strict same-site. */
const adminCookieOpts = { ...cookieOpts, sameSite: "strict" as const, maxAge: 60 * 60 * 12 };

export async function startAdminSession(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true } });
  (await cookies()).set(ADMIN_COOKIE, await signSession(userId, user.sessionVersion, "admin"), adminCookieOpts);
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
}

export async function endAdminSession() {
  (await cookies()).delete(ADMIN_COOKIE);
}

/** The signed-in platform admin, or null. Only users flagged as platform admins qualify. */
export async function getAdminSession() {
  const tok = await readSession((await cookies()).get(ADMIN_COOKIE)?.value, "admin");
  if (!tok) return null;
  const user = await prisma.user.findUnique({
    where: { id: tok.uid },
    select: { id: true, name: true, email: true, isSuperAdmin: true, sessionVersion: true },
  });
  if (!user || !user.isSuperAdmin || user.sessionVersion !== tok.sv) return null;
  return { user: { id: user.id, name: user.name, email: user.email } };
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(WS_COOKIE);
}

export async function getSession() {
  const jar = await cookies();
  const tok = await readSession(jar.get(SESSION_COOKIE)?.value);
  if (!tok) return null;
  const user = await prisma.user.findUnique({
    where: { id: tok.uid },
    select: {
      id: true,
      name: true,
      email: true,
      isSuperAdmin: true,
      sessionVersion: true,
      disabledAt: true,
      emailVerifiedAt: true,
      memberships: {
        include: { workspace: { include: { account: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  // sessionVersion changes on password reset: old cookies stop working everywhere.
  if (!user || user.sessionVersion !== tok.sv) return null;
  // Platform admin accounts are kept out of the customer app entirely.
  if (user.isSuperAdmin) return null;
  // A platform admin can turn a login off.
  if (user.disabledAt) return null;
  const wsId = jar.get(WS_COOKIE)?.value;
  const membership = user.memberships.find((m) => m.workspaceId === wsId) ?? user.memberships[0] ?? null;
  return {
    user: { id: user.id, name: user.name, email: user.email, emailVerified: !!user.emailVerifiedAt },
    memberships: user.memberships,
    membership,
    workspace: membership?.workspace ?? null,
    account: membership?.workspace.account ?? null,
  };
}

/** For API routes: throws HttpError instead of redirecting. */
export async function requireApi(roles?: string[]) {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  if (!s.workspace || !s.membership || !s.account) throw new HttpError(400, "No workspace selected");
  if (roles && !roles.includes(s.membership.role)) {
    throw new HttpError(403, "You don't have permission to do that");
  }
  return { user: s.user, workspace: s.workspace, membership: s.membership, account: s.account };
}

/** Account-level actions (billing, branding, new workspaces): only the account owner. */
export async function requireAccountOwner() {
  const s = await requireApi();
  if (s.account.ownerId !== s.user.id) throw new HttpError(403, "Only the account owner can do that.");
  return s;
}

/** For platform admin API routes. */
export async function requireSuperAdmin() {
  const s = await getAdminSession();
  if (!s) throw new HttpError(403, "Forbidden");
  return s;
}

/** For platform admin pages: sends anyone else to the admin sign-in page. */
export async function requireAdminPage() {
  const s = await getAdminSession();
  if (!s) redirect("/admin/login");
  return s;
}

/** For pages: redirects to login / onboarding. */
export async function requirePage() {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!s.workspace || !s.membership || !s.account) redirect("/welcome");
  return {
    user: s.user,
    workspace: s.workspace,
    membership: s.membership,
    memberships: s.memberships,
    account: s.account,
  };
}

export const isAdmin = (role: string) => role === "owner" || role === "admin";
