// Real-time events for the inbox. Uses Redis pub/sub when REDIS_URL is set (so the worker
// can notify the web app), otherwise an in-process emitter.
import { EventEmitter } from "node:events";
import { hasRedis, newRedis, redis } from "./redis";

export type AppEvent = {
  workspaceId: string;
  type: "message" | "status" | "conversation" | "broadcast" | "notification" | "appointment";
  contactId?: string;
  /** Only delivered to this person (notifications). */
  userId?: string;
  notification?: { id: string; title: string; body: string; link: string; kind: string };
  /** Set on customer (inbound) messages so browsers can show a notification. */
  inbound?: { name: string; preview: string };
};

const CHANNEL = "relay:events";
const g = globalThis as unknown as { __bus?: EventEmitter; __sub?: boolean };

function bus() {
  if (!g.__bus) {
    g.__bus = new EventEmitter();
    g.__bus.setMaxListeners(10000);
  }
  return g.__bus;
}

export function publish(evt: AppEvent) {
  if (hasRedis()) {
    redis().publish(CHANNEL, JSON.stringify(evt)).catch(() => {});
  } else {
    bus().emit("evt", evt);
  }
}

function ensureRedisSubscriber() {
  if (g.__sub || !hasRedis()) return;
  g.__sub = true;
  const sub = newRedis();
  sub.subscribe(CHANNEL).catch((e) => console.error("Redis subscribe failed", e));
  sub.on("message", (_ch, msg) => {
    try {
      bus().emit("evt", JSON.parse(msg));
    } catch {
      /* ignore malformed */
    }
  });
}

export function subscribe(workspaceId: string, fn: (e: AppEvent) => void) {
  ensureRedisSubscriber();
  const handler = (e: AppEvent) => {
    if (e.workspaceId === workspaceId) fn(e);
  };
  bus().on("evt", handler);
  return () => bus().off("evt", handler);
}
