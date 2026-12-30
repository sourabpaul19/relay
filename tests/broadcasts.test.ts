import { describe, it } from "node:test";
import { expect } from "./expect";
import { audienceLabels, audienceWhere, EVERYONE, readAudience, savedAudience } from "@/lib/audience";
import { optCommand } from "@/lib/optOut";
import { isTemporaryWaError, UNREACHABLE } from "@/lib/waErrors";

describe("opt-out wording", () => {
  it("recognises common ways to stop", () => {
    for (const t of [
      "STOP", "stop.", "Stop promotions", "Please stop sending me messages", "STOP ALL", "Unsubscribe", "unsubscribe me from this list",
      "opt out", "Opt-out", "Don't message me", "don’t send me any more offers", "remove me from your list", "No more promotional messages please",
      "message band karo", "मैसेज बंद करो",
    ])
      expect([t, optCommand(t)]).toEqual([t, "STOP"]);
  });

  it("recognises coming back", () => {
    for (const t of ["START", "start please", "Subscribe", "resubscribe", "opt in", "Resume messages"]) expect([t, optCommand(t)]).toEqual([t, "START"]);
  });

  it("leaves ordinary messages alone", () => {
    for (const t of [
      "", "Can I stop by at 5?", "Don't stop!", "please stop my order", "Is there a bus stop nearby?", "What offers do you have?", "No",
      "Cancel my appointment", "When do you start?", "I want updates on my order", "stop the delivery", "no message received", "ok thanks",
    ])
      expect([t, optCommand(t)]).toEqual([t, null]);
  });
});

describe("audience", () => {
  const now = new Date("2026-06-30T00:00:00Z");

  it("always leaves out people who opted out", () => {
    expect(audienceWhere("w", EVERYONE, now)).toEqual({ AND: [{ workspaceId: "w", optedOut: false }] });
  });

  it("combines tags, stage and activity", () => {
    const a = readAudience({ tags: ["vip", "vip", "repeat"], match: "all", stage: "s1", activity: "quiet30" });
    expect(a.tags).toEqual(["vip", "repeat"]);
    const and = audienceWhere("w", a, now).AND as Record<string, unknown>[];
    expect((and[1]!.AND as unknown[]).length).toBe(2);
    expect(and[2]).toEqual({ stageId: "s1" });
    expect(and[3]).toEqual({ lastInboundAt: { lt: new Date("2026-05-31T00:00:00Z") } });
    expect(audienceLabels(a, [{ id: "s1", name: "Won" }])).toEqual(["vip + repeat", "Stage: Won", "Quiet for over 30 days"]);
  });

  it("refuses filters it doesn't understand instead of messaging everyone", () => {
    for (const bad of [null, [], "vip", { tags: "vip" }, { tags: [1] }, { tags: [""] }, { match: "none" }, { activity: "toString" }, { stage: 5 }]) {
      let refused = false;
      try {
        readAudience(bad);
      } catch {
        refused = true;
      }
      expect([bad, refused]).toEqual([bad, true]);
    }
  });

  it("still understands broadcasts saved with one tag", () => {
    expect(savedAudience({ audience: "", tag: "vip" }).tags).toEqual(["vip"]);
    expect(savedAudience({ audience: "", tag: "" })).toEqual(EVERYONE);
  });
});

describe("retrying failed messages", () => {
  it("retries only trouble that passes and surely sent nothing", () => {
    for (const e of ["(#130429) Rate limit hit", "(#131016) Service unavailable", `${UNREACHABLE}: ECONNREFUSED`]) expect([e, isTemporaryWaError(e)]).toEqual([e, true]);
    for (const e of [null, "", "(#131026) Message undeliverable", "(#131050) Marketing off", "(#131049) Held back", "The request timed out"]) expect([e, isTemporaryWaError(e)]).toEqual([e, false]);
  });
});
