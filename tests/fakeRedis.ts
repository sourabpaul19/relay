// A tiny Redis stand-in for tests: a real TCP server speaking enough of the Redis protocol for
// the cache (MGET, SET … EX), so the real ioredis client and its timeouts are exercised.
import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

export async function fakeRedis() {
  const data = new Map<string, { value: string; expires: number }>();
  const sockets = new Set<Socket>();
  const ctl = {
    data,
    commands: [] as string[][],
    /** Never answer reads and writes, like a stalled network. */
    hang: false,
    /** Moves the clock forward, to test expiry without waiting. */
    skipMs: 0,
    url: "",
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const s of sockets) s.destroy();
      }),
  };
  const now = () => Date.now() + ctl.skipMs;
  const bulk = (v: string | null) => (v === null ? "$-1\r\n" : `$${Buffer.byteLength(v)}\r\n${v}\r\n`);
  const get = (k: string) => {
    const e = data.get(k);
    return e && e.expires > now() ? e.value : null;
  };
  const run = (args: string[]) => {
    const name = args[0]!.toUpperCase();
    if (name === "INFO") return bulk("redis_version:7.0.0\r\nloading:0\r\n");
    if (name === "MGET" || name === "SET") {
      ctl.commands.push(args);
      if (ctl.hang) return "";
      if (name === "MGET") return `*${args.length - 1}\r\n${args.slice(1).map((k) => bulk(get(k))).join("")}`;
      if (args[3]?.toUpperCase() !== "EX") return "-ERR every key must expire\r\n";
      data.set(args[1]!, { value: args[2]!, expires: now() + Number(args[4]) * 1000 });
    }
    return "+OK\r\n";
  };
  const server = createServer((s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
    s.on("error", () => {});
    let buf = Buffer.alloc(0);
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const parsed = parse(buf);
        if (!parsed) return;
        buf = buf.subarray(parsed.used);
        s.write(run(parsed.args));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  ctl.url = `redis://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return ctl;
}

/** One complete command (an array of bulk strings) from the start of the buffer, or null. */
function parse(buf: Buffer): { args: string[]; used: number } | null {
  let at = 0;
  const line = () => {
    const end = buf.indexOf("\r\n", at);
    if (end < 0) return null;
    const text = buf.toString("utf8", at + 1, end); // skips the "*" or "$"
    at = end + 2;
    return Number(text);
  };
  const count = line();
  if (count === null) return null;
  const args: string[] = [];
  for (let i = 0; i < count; i++) {
    const size = line();
    if (size === null || buf.length < at + size + 2) return null;
    args.push(buf.toString("utf8", at, at + size));
    at += size + 2;
  }
  return { args, used: at };
}
