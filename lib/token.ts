// Edge-safe session token helpers (used by the proxy and server code).
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "session";
export const WS_COOKIE = "ws";
/** Platform admins sign in separately, with their own cookie and token kind. */
export const ADMIN_COOKIE = "admin_session";
export type SessionKind = "user" | "admin";

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET must be set (32+ characters) in production");
    }
    return new TextEncoder().encode("dev-only-secret-change-me-0123456789");
  }
  return new TextEncoder().encode(s);
}

export async function signSession(userId: string, sessionVersion: number, kind: SessionKind = "user") {
  return new SignJWT({ uid: userId, sv: sessionVersion, k: kind })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(kind === "admin" ? "12h" : "30d")
    .sign(secret());
}

/** Verifies a token of the given kind: a customer token never opens the admin area, nor the reverse. */
export async function readSession(token?: string | null, kind: SessionKind = "user"): Promise<{ uid: string; sv: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.uid !== "string") return null;
    if ((payload.k ?? "user") !== kind) return null;
    return { uid: payload.uid, sv: typeof payload.sv === "number" ? payload.sv : 0 };
  } catch {
    return null;
  }
}
