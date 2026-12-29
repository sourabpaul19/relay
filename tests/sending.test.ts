import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { expect } from "./expect";
import { readRequestId, requestIds } from "@/lib/requestId";
import { MAX_ROWS, pageLimit } from "@/lib/paging";
import { fetchSubscription } from "@/lib/razorpay";

describe("Request ids for sends", () => {
  it("keeps the id while the same content is retried", () => {
    const ids = requestIds();
    expect(ids.idFor({ text: "Hi" })).toBe(ids.idFor({ text: "Hi" }));
  });
  it("gives edited content, and the next send, a new id", () => {
    const ids = requestIds();
    const first = ids.idFor({ text: "Hi" });
    assert.notEqual(ids.idFor({ text: "Hi!" }), first);
    const second = ids.idFor({ text: "Hi" });
    ids.done();
    assert.notEqual(ids.idFor({ text: "Hi" }), second);
  });
  it("makes ids the server accepts, and ignores anything else", () => {
    const id = requestIds().idFor({});
    expect(readRequestId(id)).toBe(id);
    for (const bad of [undefined, null, 5, "", "short", "x".repeat(65), "has spaces in the middle"]) {
      expect(readRequestId(bad)).toBe(undefined);
    }
  });
});

describe("Load older limits", () => {
  it("never goes below one page or above the cap", () => {
    for (const bad of [null, "", "abc", "-5", "10", "Infinity"]) expect(pageLimit(bad, 200)).toBe(200);
    expect(pageLimit("400", 200)).toBe(400);
    expect(pageLimit("99999999", 200)).toBe(MAX_ROWS);
  });
});

describe("Razorpay timeout", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    mock.restoreAll();
  });
  /** Runs with a 20 ms limit in place of the real one. */
  function shortTimeout() {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const timeout = mock.method(AbortSignal, "timeout", () => real(20));
    mock.method(console, "error", () => {});
    return timeout;
  }
  const hang = (signal: AbortSignal) =>
    new Promise<never>((_, reject) => {
      const alive = setTimeout(() => {}, 5000);
      signal.addEventListener("abort", () => { clearTimeout(alive); reject(signal.reason); });
    });
  const timedOut = (e: unknown) => (e as { status?: number }).status === 504 && /too long/.test((e as Error).message);

  it("gives up when Razorpay doesn't answer", async () => {
    const timeout = shortTimeout();
    globalThis.fetch = ((_: string, init: RequestInit) => hang(init.signal!)) as typeof fetch;
    await assert.rejects(fetchSubscription({ keyId: "rzp_test_x", keySecret: "s" }, "sub_1"), timedOut);
    expect(timeout.mock.calls[0]!.arguments[0] as number).toBe(15_000);
  });
  it("gives up when the reply stalls halfway", async () => {
    shortTimeout();
    globalThis.fetch = (async (_: string, init: RequestInit) => ({ ok: true, status: 200, json: () => hang(init.signal!) })) as unknown as typeof fetch;
    await assert.rejects(fetchSubscription({ keyId: "rzp_test_x", keySecret: "s" }, "sub_1"), timedOut);
  });
  it("still passes on Razorpay's own errors", async () => {
    globalThis.fetch = (async () => Response.json({ error: { description: "No such subscription" } }, { status: 400 })) as unknown as typeof fetch;
    await assert.rejects(fetchSubscription({ keyId: "rzp_test_x", keySecret: "s" }, "sub_1"), /No such subscription/);
  });
});
