import IORedis, { type Redis, type RedisOptions } from "ioredis";

export const hasRedis = () => !!process.env.REDIS_URL;

const g = globalThis as unknown as { __redis?: Redis };

/** Shared connection for commands. */
export function redis(): Redis {
  if (!g.__redis) g.__redis = newRedis();
  return g.__redis;
}

/**
 * BullMQ (worker queue) requires maxRetriesPerRequest: null, which makes commands wait while
 * Redis is down. On Vercel Redis is only for live updates and rate limits, so fail fast instead
 * of letting a request hang until its time limit.
 */
export function newRedis(options: RedisOptions = {}): Redis {
  return process.env.VERCEL
    ? new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: 2, connectTimeout: 5_000, ...options })
    : new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null, ...options });
}
