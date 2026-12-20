import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Encrypts WhatsApp access tokens at rest (AES-256-GCM, key derived from AUTH_SECRET).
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
