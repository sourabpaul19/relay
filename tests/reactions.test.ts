import { describe, it } from "node:test";
import { expect } from "./expect";
import { activityText, quoteText, type ActivityItem } from "@/components/MessageParts";

async function capture(run: (ws: { waPhoneNumberId: string; waAccessToken: string; waBusinessAccountId: null }) => Promise<unknown>) {
  const sent: Record<string, unknown>[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 });
  }) as typeof fetch;
  try {
    await run({ waPhoneNumberId: "123", waAccessToken: "token", waBusinessAccountId: null });
  } finally {
    globalThis.fetch = real;
  }
  return sent;
}

describe("replies and reactions sent to WhatsApp", () => {
  it("quotes the original message with context.message_id", async () => {
    const { sendText, sendMedia } = await import("@/lib/whatsapp");
    const sent = await capture(async (ws) => {
      await sendText(ws, "919800000000", "Yes we deliver", "wamid.orig");
      await sendText(ws, "919800000000", "No quote");
      await sendMedia(ws, "919800000000", "image", "m1", "Here", "a.jpg", false, "wamid.orig");
    });
    expect(sent[0]!.context).toEqual({ message_id: "wamid.orig" });
    expect(sent[0]!.text).toEqual({ body: "Yes we deliver", preview_url: true });
    expect("context" in sent[1]!).toBe(false);
    expect(sent[2]!.context).toEqual({ message_id: "wamid.orig" });
  });

  it("sends a reaction, and an empty emoji to remove it", async () => {
    const { sendReaction } = await import("@/lib/whatsapp");
    const sent = await capture(async (ws) => {
      await sendReaction(ws, "919800000000", "wamid.orig", "👍");
      await sendReaction(ws, "919800000000", "wamid.orig", "");
    });
    expect(sent[0]!.type).toBe("reaction");
    expect(sent[0]!.reaction).toEqual({ message_id: "wamid.orig", emoji: "👍" });
    expect(sent[1]!.reaction).toEqual({ message_id: "wamid.orig", emoji: "" });
  });
});

describe("chat display helpers", () => {
  it("describes quoted media by type and trims long text", () => {
    expect(quoteText({ body: "🎤 Voice message", media: { id: "1", kind: "voice", fileName: "v.ogg" } })).toBe("🎤 Voice message");
    expect(quoteText({ body: "line one\n\nline two", media: null })).toBe("line one line two");
    expect(quoteText({ body: "x".repeat(400), media: null }).length).toBe(160);
  });

  it("writes customer history in plain words", () => {
    const a = (type: string, detail: string, actor = "Priya"): ActivityItem => ({ id: "1", type, detail, actor, createdAt: "" });
    const money = (n: number) => `₹${n}`;
    expect(activityText(a("stage", "Won"), money)).toBe("Priya moved this lead to Won");
    expect(activityText(a("assigned", "Rahul"), money)).toBe("Priya assigned it to Rahul");
    expect(activityText(a("assigned", "Priya"), money)).toBe("Priya took the conversation");
    expect(activityText(a("opted_out", "", "Customer"), money)).toBe("Customer opted out (replied STOP)");
    expect(activityText(a("deal", "2400"), money)).toBe("Priya set deal value to ₹2400");
  });
});
