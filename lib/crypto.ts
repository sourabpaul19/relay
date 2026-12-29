import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Encrypts saved tokens and secrets at rest (AES-256-GCM, key derived from ENCRYPTION_KEY or AUTH_SECRET).
function key() {
  const secret =
    process.env.ENCRYPTION_KEY || process.env.AUTH_SECRET || "dev-only-secret-change-me-0123456789";
  return createHash("sha256").update(secret).digest();
}

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function decrypt(value: string | null | undefined) {
  if (!value) return "";
  if (!value.startsWith("v1:")) return value;
  const b = Buffer.from(value.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

/** Like decrypt, but "" when the value can't be read (the encryption key was changed since it was saved). */
export function tryDecrypt(value: string | null | undefined) {
  try {
    return decrypt(value);
  } catch {
    return "";
  }
}

/** A stable token for one purpose and id, made from the server's key, so it needn't be stored. */
export const deriveToken = (purpose: string, id: string) =>
  createHmac("sha256", key()).update(`${purpose}:${id}`).digest("hex").slice(0, 40);

/** Compares two strings without leaking where they differ. */
export function sameText(a: string, b: string) {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}
