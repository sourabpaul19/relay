import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { expect } from "./expect";
import { cached, clearCache, closeCache } from "@/lib/cache";
import { fakeRedis } from "./fakeRedis";

type Fake = Awaited<ReturnType<typeof fakeRedis>>;
const original = process.env.REDIS_URL;
let server: Fake;

/** A query that answers 1, 2, 3… so a repeated answer proves it came from the cache. */
function counter() {
  let n = 0;
  return async () => ({ n: ++n });
}

beforeEach(async () => {
  server = await fakeRedis();
  process.env.REDIS_URL = server.url;
  mock.method(console, "warn", () => {});
});
afterEach(async () => {
  closeCache();
  await server.close();
  mock.restoreAll();
  if (original === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = original;
});

describe("cache with Redis", () => {
  it("runs the query on a miss and reuses the answer on a hit", async () => {
    const load = counter();
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 1 });
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 1 });
    expect(await cached("w1", "stats", "b", 60, load)).toEqual({ n: 2 });
  });

  it("runs the query again after the expiry", async () => {
    const load = counter();
    await cached("w1", "stats", "a", 60, load);
    server.skipMs = 59_000;
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 1 });
    server.skipMs = 61_000;
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 2 });
  });

  it("forgets everything in a cleared group", async () => {
    const load = counter();
    await cached("w1", "stats", "a", 60, load);
    await cached("w1", "stats", "b", 60, load);
    await clearCache("w1", "stats");
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 3 });
    expect(await cached("w1", "stats", "b", 60, load)).toEqual({ n: 4 });
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 3 });
  });

  it("clears the numbers when contacts change, but keeps tags when only messages do", async () => {
    const load = counter();
    await cached("w1", "contacts", "tags", 60, load); // 1
    await cached("w1", "stats", "report", 60, load); // 2
    await clearCache("w1", "stats");
    expect(await cached("w1", "contacts", "tags", 60, load)).toEqual({ n: 1 });
    expect(await cached("w1", "stats", "report", 60, load)).toEqual({ n: 3 });
    await clearCache("w1", "contacts");
    expect(await cached("w1", "contacts", "tags", 60, load)).toEqual({ n: 4 });
    expect(await cached("w1", "stats", "report", 60, load)).toEqual({ n: 5 });
  });

  it("keeps workspaces apart, for reading and for clearing", async () => {
    const load = counter();
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 1 });
    expect(await cached("w2", "stats", "a", 60, load)).toEqual({ n: 2 });
    await clearCache("w1", "stats");
    expect(await cached("w2", "stats", "a", 60, load)).toEqual({ n: 2 });
    expect([...server.data.keys()].every((k) => k.startsWith("cache:v1:w1:") || k.startsWith("cache:v1:w2:"))).toBe(true);
  });

  it("does not keep an answer read before a write that finished first", async () => {
    let release = () => {};
    const slow = cached("w1", "stats", "a", 60, async () => {
      await new Promise<void>((r) => (release = r));
      return "old";
    });
    while (!server.commands.length) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20));
    await clearCache("w1", "stats");
    release();
    expect(await slow).toBe("old");
    expect(await cached("w1", "stats", "a", 60, async () => "new")).toBe("new");
  });

  it("caches empty answers, ignores unreadable entries and passes query errors on", async () => {
    let runs = 0;
    const nothing = async (): Promise<null> => (runs++, null);
    await cached("w1", "stats", "none", 60, nothing);
    expect(await cached("w1", "stats", "none", 60, nothing)).toBe(null);
    expect(runs).toBe(1);

    server.data.set("cache:v1:w1:stats:data:bad", { value: "{oops", expires: Number.POSITIVE_INFINITY });
    expect(await cached("w1", "stats", "bad", 60, async () => "fine")).toBe("fine");

    const failed = await cached("w1", "stats", "err", 60, async (): Promise<string> => {
      throw new Error("query failed");
    }).catch((e: Error) => e.message);
    expect(failed).toBe("query failed");
    expect(await cached("w1", "stats", "err", 60, async () => "ok")).toBe("ok");
  });

  it("refuses dates at compile time", async () => {
    // @ts-expect-error a Date would come back as a string
    await cached("w1", "stats", "date", 60, async () => ({ at: new Date() }));
  });
});

describe("cache without a working Redis", () => {
  it("just runs the query when REDIS_URL is not set", async () => {
    delete process.env.REDIS_URL;
    const load = counter();
    await cached("w1", "stats", "a", 60, load);
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 2 });
    await clearCache("w1", "contacts");
    expect(server.commands.length).toBe(0);
  });

  it("falls back quickly when Redis is down, then stops trying for a while", async () => {
    await server.close();
    const load = counter();
    const t = performance.now();
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 1 });
    expect(performance.now() - t < 1000).toBe(true);
    const again = performance.now();
    for (let i = 0; i < 20; i++) await cached("w1", "stats", "a", 60, load);
    await clearCache("w1", "contacts");
    expect(performance.now() - again < 200).toBe(true);
  });

  it("falls back quickly when Redis accepts commands but never answers", async () => {
    const load = counter();
    await cached("w1", "stats", "a", 60, load);
    server.hang = true;
    const t = performance.now();
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 2 });
    expect(performance.now() - t < 1000).toBe(true);
    const c = performance.now();
    await clearCache("w1", "stats");
    expect(performance.now() - c < 3000).toBe(true);
  });

  it("clears on a new connection when the old one has gone stale", async () => {
    const load = counter();
    await cached("w1", "stats", "a", 60, load);
    server.hang = true;
    setTimeout(() => (server.hang = false), 100); // the command already sent is never answered
    await clearCache("w1", "stats");
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 2 });
  });

  it("uses Redis again once it is back", async () => {
    const load = counter();
    server.hang = true;
    await cached("w1", "stats", "a", 60, load); // 1
    server.hang = false;
    await cached("w1", "stats", "a", 60, load); // 2, still paused
    expect(server.commands.length).toBe(1);
    await new Promise((r) => setTimeout(r, 400)); // reconnected
    const later = Date.now() + 6_000;
    mock.method(Date, "now", () => later);
    await cached("w1", "stats", "a", 60, load); // 3, saved
    expect(await cached("w1", "stats", "a", 60, load)).toEqual({ n: 3 });
  });
});
