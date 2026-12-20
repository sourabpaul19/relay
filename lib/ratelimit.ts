import { HttpError } from "./errors";
import { hasRedis, redis } from "./redis";

const mem = new Map<string, { n: number; reset: number }>();

/** Fixed-window rate limit. Throws 429 when `limit` hits within `windowSec` are exceeded. */
export async function rateLimit(key: string, limit: number, windowSec: number) {
  let count: number;
  if (hasRedis()) {
    const k = `rl:${key}`;
    count = await redis().incr(k);
    if (count === 1) await redis().expire(k, windowSec);
  } else {
    const now = Date.now();
    const e = mem.get(key);
    if (!e || e.reset < now) {
      mem.set(key, { n: 1, reset: now + windowSec * 1000 });
      count = 1;
    } else count = ++e.n;
    if (mem.size > 50000) mem.clear();
  }
  if (count > limit) throw new HttpError(429, "Too many attempts. Please wait a few minutes and try again.");
}

export function clientIp(req: Request) {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown"
  );
}
