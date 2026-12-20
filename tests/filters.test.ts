import { describe, it } from "node:test";
import { expect } from "./expect";
import { contactOrder, contactWhere, readFilters } from "@/lib/contactFilters";
import { EMOJI_CATEGORIES, searchEmoji } from "@/lib/emoji";
import { fmtAgo } from "@/lib/util";
import { dayList, resolveRange } from "@/lib/reports";

describe("contact filters", () => {
  it("reads filters from a query string and ignores unknown keys", () => {
    const f = readFilters(new URLSearchParams("q=asha&tag=VIP&evil=1&stage=none"));
    expect(f.q).toBe("asha");
    expect(f.tag).toBe("VIP");
    expect(f.stage).toBe("none");
    expect("evil" in f).toBe(false);
  });

  it("always scopes to the workspace and normalises the tag", () => {
    const w = contactWhere("ws1", readFilters(new URLSearchParams("tag=Big Spender&owner=none")));
    const and = (w as { AND: Record<string, unknown>[] }).AND;
    expect(and[0]).toEqual({ workspaceId: "ws1" });
    expect(and).toEqual([{ workspaceId: "ws1" }, { tags: { contains: ",big-spender," } }, { assigneeId: null }]);
  });

  it("matches phone digits only when the query looks like a number", () => {
    const byName = JSON.stringify(contactWhere("w", readFilters(new URLSearchParams("q=asha"))));
    const byPhone = JSON.stringify(contactWhere("w", readFilters(new URLSearchParams("q=%2B91 98123"))));
    expect(byName.includes('"phone"')).toBe(false);
    expect(byPhone).toContain('"phone":{"contains":"9198123"}');
  });

  it("drops invalid status values instead of passing them to the database", () => {
    const w = JSON.stringify(contactWhere("w", readFilters(new URLSearchParams("status=hacked"))));
    expect(w.includes("hacked")).toBe(false);
  });

  it("sorts by recent activity by default", () => {
    expect(contactOrder("")[0]).toEqual({ lastMessageAt: { sort: "desc", nulls: "last" } });
    expect(contactOrder("name")[0]).toEqual({ name: "asc" });
  });
});

describe("emoji search", () => {
  it("finds emoji by keyword prefix", () => {
    expect(searchEmoji("thank").map((e) => e.char).includes("🙏")).toBe(true);
    expect(searchEmoji("deliv").map((e) => e.char).includes("🚚")).toBe(true);
  });
  it("requires every term to match", () => {
    expect(searchEmoji("heart broken").map((e) => e.char)).toEqual(["💔"]);
  });
  it("has no empty entries", () => {
    for (const c of EMOJI_CATEGORIES) for (const e of c.items) expect(e.char.length > 0 && e.words.length > 0).toBe(true);
  });
});

describe("report ranges", () => {
  const get = (o: Record<string, string>) => (k: string) => o[k];
  it("defaults to the last 30 days including today", () => {
    const r = resolveRange(get({}), "Asia/Kolkata");
    expect(r.days).toBe(30);
    expect(dayList(r).length).toBe(30);
    expect(dayList(r)[29]).toBe(r.to);
  });
  it("swaps reversed custom dates and caps them at one year", () => {
    const r = resolveRange(get({ range: "custom", from: "2026-03-10", to: "2026-03-01" }), "UTC");
    expect([r.from, r.to, r.days]).toEqual(["2026-03-01", "2026-03-10", 10]);
    const long = resolveRange(get({ range: "custom", from: "2020-01-01", to: "2026-01-01" }), "UTC");
    expect(long.days).toBe(366);
  });
  it("falls back to 30 days on malformed input", () => {
    expect(resolveRange(get({ range: "custom", from: "nope", to: "2026-01-01" }), "UTC").days).toBe(30);
    expect(resolveRange(get({ range: "9999" }), "UTC").days).toBe(30);
  });
});

describe("fmtAgo", () => {
  it("formats compact ages", () => {
    expect(fmtAgo(new Date(Date.now() - 30_000))).toBe("now");
    expect(fmtAgo(new Date(Date.now() - 5 * 60_000))).toBe("5m");
    expect(fmtAgo(new Date(Date.now() - 3 * 3600_000))).toBe("3h");
    expect(fmtAgo(new Date(Date.now() - 2 * 86400_000))).toBe("2d");
  });
});
