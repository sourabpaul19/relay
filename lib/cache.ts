// Short-lived cache in Redis for a few slow, repeated read queries.
//
//   const tags = await cached(workspaceId, "contacts", "tags", 300, () => slowQuery());
//   await clearCache(workspaceId, "contacts"); // after every write that changes the answer
//
// How it works
// - Without REDIS_URL, `cached` just runs the query and `clearCache` does nothing.
// - Every key starts with the workspace ID, so one customer can never read another's data. If a
//   result also depends on the user or role, put that in `name`.
// - Clearing changes one version number per workspace and group instead of hunting for keys. An
//   entry only counts if it was saved under the current version. The version is read before the
//   query runs, so a slow query that began before a write can't put its old answer back.
// - Redis trouble never breaks a request: reads give up after READ_WAIT and use the database, then
//   leave Redis alone for PAUSE. If a clear can't reach Redis, old data lasts at most until the
//   entry's expiry, so keep expiries short.
//
// Never cache secrets, sessions, permission checks, the Razorpay mode, or plan-limit checks here.
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { hasRedis, newRedis } from "./redis";

/**
 * contacts: tags and audience sizes. Changed by contact edits, imports and tagging.
 * stats: dashboard and reports. Changed by messages, contacts, stages, members and broadcasts.
 */
type Group = "contacts" | "stats";

/** Contact changes show up in the numbers too, so clearing "contacts" also clears "stats". */
const CLEARS: Record<Group, Group[]> = { contacts: ["contacts", "stats"], stats: ["stats"] };

const READ_WAIT = 250; // ms: longest a page waits for Redis, per step
const CLEAR_WAIT = 1_000; // ms: clears wait longer, so a cold start's first write still clears
const PAUSE = 5_000; // ms without trying Redis after it failed
const VERSION_TTL = 86_400; // s: must be longer than any entry's expiry

/** Only data that survives JSON: a Date would come back as a string. */
export type JsonSafe<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends Date | bigint | symbol | ((...args: never[]) => unknown) | Map<unknown, unknown> | Set<unknown>
    ? never
    : { [K in keyof T]: JsonSafe<T[K]> };

const g = globalThis as unknown as { __cache?: { client: Redis; pausedUntil: number } };

/** Its own connection: the shared one may wait forever while Redis is down (see lib/redis.ts). */
function state() {
  if (!g.__cache) {
    const client = newRedis({
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: READ_WAIT,
      retryStrategy: (n) => Math.min(n * 200, PAUSE),
    });
    client.on("error", () => {}); // reported once per pause, below
    g.__cache = { client, pausedUntil: 0 };
  }
  return g.__cache;
}

function waitReady(client: Redis, ms: number): Promise<void> {
  if (client.status === "ready") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      client.off("ready", done);
      reject(new Error("not connected"));
    }, ms);
    client.once("ready", done);
  });
}

function pause(e: unknown) {
  const s = state();
  if (Date.now() >= s.pausedUntil) {
    console.warn("[cache] Redis unavailable, using the database:", e instanceof Error ? e.message : e);
  }
  s.pausedUntil = Date.now() + PAUSE;
}

/** Runs a command, or returns undefined if Redis can't answer in time. */
async function attempt<T>(wait: number, run: (c: Redis) => Promise<T>): Promise<T | undefined> {
  const s = state();
  if (Date.now() < s.pausedUntil) return undefined;
  try {
    await waitReady(s.client, wait);
    return await run(s.client);
  } catch (e) {
    // A connection that stopped answering (a paused serverless function, a dead network path) looks
    // open for minutes. Replace it.
    if (s.client.status === "ready") s.client.disconnect(true);
    pause(e);
    return undefined;
  }
}

const versionKey = (workspaceId: string, group: Group) => `cache:v1:${workspaceId}:${group}:version`;
const entryKey = (workspaceId: string, group: Group, name: string) => `cache:v1:${workspaceId}:${group}:data:${name}`;

/**
 * Returns the cached result of `load`, or runs it and keeps the result for `seconds`.
 * `name` must include everything the result depends on besides the workspace. If a result's shape
 * changes, change its name too, so a new release doesn't read entries saved by the old one.
 */
export async function cached<T>(
  workspaceId: string,
  group: Group,
  name: string,
  seconds: number,
  load: () => Promise<T>,
  // Compile-time check only: refuses results that JSON would change.
  ..._jsonSafe: T extends JsonSafe<T> ? [] : [error: "This result holds a Date or another type that JSON changes."]
): Promise<T> {
  if (!hasRedis()) return load();
  const key = entryKey(workspaceId, group, name);
  const found = await attempt(READ_WAIT, (c) => c.mget(key, versionKey(workspaceId, group)));
  if (!found) return load();

  const version = found[1] ?? "0";
  if (found[0]) {
    try {
      const entry = JSON.parse(found[0]) as { v: string; d: T };
      if (entry.v === version) return entry.d;
    } catch {
      /* unreadable entry: treat as a miss */
    }
  }
  const data = await load();
  if (data !== undefined) {
    await attempt(READ_WAIT, (c) => c.set(key, JSON.stringify({ v: version, d: data }), "EX", seconds));
  }
  return data;
}

/**
 * Forgets a workspace's cached results. Await it after the database write has committed and before
 * `publish`, which makes browsers read again. Never throws.
 */
export async function clearCache(workspaceId: string, group: Group): Promise<void> {
  if (!hasRedis()) return;
  const run = (c: Redis) =>
    Promise.all(CLEARS[group].map((x) => c.set(versionKey(workspaceId, x), randomUUID(), "EX", VERSION_TTL)));
  const s = state();
  // A missed clear shows old data, so a pause only holds clears back while there is no connection.
  // If a connection that looked fine didn't answer, it may only be stale: try once more on a new one.
  for (let tries = 0; tries < 2; tries++) {
    const wasReady = s.client.status === "ready";
    if (wasReady || tries) s.pausedUntil = 0;
    if ((await attempt(CLEAR_WAIT, run)) || !wasReady) return;
  }
}

/** Closes the connection, for shutdown and tests. */
export function closeCache() {
  g.__cache?.client.disconnect();
  g.__cache = undefined;
}
