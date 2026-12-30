import { describe, it } from "node:test";
import { expect } from "./expect";

const H = 3600_000;
const ws = { name: "Bloom Bakery", timezone: "Asia/Kolkata" };
const start = new Date("2026-12-21T05:30:00Z"); // Mon 21 Dec, 11:00 AM in India
const appt = { title: "Cake tasting", startsAt: start, location: "MG Road shop" };

describe("appointment reminder timing", () => {
  it("cleans up the offsets setting", async () => {
    const { parseOffsets } = await import("@/lib/appointments");
    expect(parseOffsets("120, 1440,abc,-5,120,99999")).toEqual([1440, 120]);
    expect(parseOffsets("")).toEqual([]);
  });

  it("skips reminders whose time already passed when booking", async () => {
    const { initialDone } = await import("@/lib/appointments");
    expect(initialDone(start, [1440, 120], new Date(start.getTime() - 3 * H))).toBe("1440");
    expect(initialDone(start, [1440, 120], new Date(start.getTime() - 48 * H))).toBe("");
  });

  it("sends each reminder once, at its time", async () => {
    const { dueReminders } = await import("@/lib/appointments");
    const offsets = [1440, 120];
    const at = (h: number, done = "") => dueReminders({ startsAt: start, remindersDone: done }, offsets, new Date(start.getTime() - h * H));
    expect(at(30)).toEqual({ due: [], send: null, missed: null });
    expect(at(23.9)).toEqual({ due: [1440], send: 1440, missed: null });
    expect(at(23.9, "1440")).toEqual({ due: [], send: null, missed: null });
    expect(at(1.9, "1440")).toEqual({ due: [120], send: 120, missed: null });
  });

  it("sends only the latest one after downtime", async () => {
    const { dueReminders } = await import("@/lib/appointments");
    const offsets = [1440, 120];
    // Server was down from the day before until 1h50 before: both are due, only the 2-hour one is sent.
    expect(dueReminders({ startsAt: start, remindersDone: "" }, offsets, new Date(start.getTime() - 1.84 * H))).toEqual({ due: [1440, 120], send: 120, missed: null });
  });

  it("still sends a late reminder while it's useful, and reports it as missed when it isn't", async () => {
    const { dueReminders } = await import("@/lib/appointments");
    const at = (h: number, offsets: number[], done = "") => dueReminders({ startsAt: start, remindersDone: done }, offsets, new Date(start.getTime() - h * H));
    // An hour late, an hour left: the customer still gets it.
    expect(at(1, [1440, 120], "1440")).toEqual({ due: [120], send: 120, missed: null });
    // Ten hours late, half a day left.
    expect(at(14, [1440, 120])).toEqual({ due: [1440], send: 1440, missed: null });
    // Fifteen minutes left, or already started: too late.
    expect(at(0.25, [1440, 120], "1440")).toEqual({ due: [120], send: null, missed: 120 });
    expect(at(-3, [1440, 120])).toEqual({ due: [1440, 120], send: null, missed: 120 });
    // A short reminder that is only a little late still goes out.
    expect(at(0.3, [30])).toEqual({ due: [30], send: 30, missed: null });
  });

  it("doesn't send two in a row", async () => {
    const { dueReminders } = await import("@/lib/appointments");
    const at = (h: number, offsets: number[], done = "") => dueReminders({ startsAt: start, remindersDone: done }, offsets, new Date(start.getTime() - h * H));
    // The day-before one goes out 2.5 hours before, so it covers the 2-hour one too.
    expect(at(2.5, [1440, 120])).toEqual({ due: [1440, 120], send: 1440, missed: null });
    // A closer one was already handled: the older one is dropped quietly.
    expect(at(1, [1440, 120], "120")).toEqual({ due: [1440], send: null, missed: null });
  });
});

describe("booked, moved and cancelled messages", () => {
  it("says what happened and when", async () => {
    const { updateText } = await import("@/lib/appointments");
    const c = { name: "Kavya Nair" };
    expect(updateText("booked", appt, c, ws)).toBe(
      "Hi Kavya, your *Cake tasting* with Bloom Bakery is booked for *Mon, 21 Dec at 11:00 am*.\n\n📍 MG Road shop\n\nReply here if you need to change it."
    );
    expect(updateText("moved", appt, c, ws).includes("has been moved to *Mon, 21 Dec at 11:00 am*")).toBe(true);
    expect(updateText("cancelled", appt, c, ws).includes("on *Mon, 21 Dec at 11:00 am* has been cancelled.")).toBe(true);
  });

  it("fills the booking template", async () => {
    const { updateParams } = await import("@/lib/appointments");
    expect(updateParams("booked", appt, { name: "" }, ws, 4)).toEqual(["there", "Cake tasting", "Bloom Bakery", "booked for Mon, 21 Dec at 11:00 am (MG Road shop)"]);
    expect(updateParams("cancelled", appt, { name: "Kavya" }, ws, 5).slice(3)).toEqual(["cancelled (it was on Mon, 21 Dec at 11:00 am)", "-"]);
  });
});

describe("who gets notified", () => {
  it("falls back to the owner when nobody on the team is assigned", async () => {
    const { pickRecipient } = await import("@/lib/activity");
    const team = [{ userId: "a", role: "agent" }, { userId: "o", role: "owner" }];
    expect(pickRecipient(team, ["a", "o"])).toBe("a");
    expect(pickRecipient(team, [null, undefined])).toBe("o");
    expect(pickRecipient(team, ["left-the-team", null])).toBe("o");
    expect(pickRecipient([], ["a"]) === null).toBe(true);
  });
});

describe("appointment reminder message", () => {
  it("reads naturally in the workspace time zone", async () => {
    const { reminderText } = await import("@/lib/appointments");
    const t = reminderText(appt, { name: "Kavya Nair" }, ws);
    expect(t.startsWith("Hi Kavya, this is a reminder of your *Cake tasting* with Bloom Bakery on *Mon, 21 Dec at 11:00 am*.")).toBe(true);
    expect(t.includes("📍 MG Road shop")).toBe(true);
    expect(reminderText({ ...appt, location: "" }, { name: "" }, ws).includes("📍")).toBe(false);
  });

  it("fills the template variables on one line each", async () => {
    const { reminderParams } = await import("@/lib/appointments");
    expect(reminderParams({ ...appt, title: "Cake\ntasting" }, { name: "Kavya Nair" }, ws, 5)).toEqual([
      "Kavya",
      "Cake tasting",
      "Bloom Bakery",
      "Mon, 21 Dec at 11:00 am",
      "MG Road shop",
    ]);
    expect(reminderParams({ ...appt, location: "" }, { name: "Kavya" }, ws, 6).slice(4)).toEqual(["as discussed", "-"]);
  });

  it("ties the template's buttons to the appointment", async () => {
    const { buttonPayloads } = await import("@/lib/appointments");
    const buttons = JSON.stringify([
      { type: "QUICK_REPLY", text: "Confirm" },
      { type: "QUICK_REPLY", text: "Reschedule" },
      { type: "URL", text: "Map", url: "https://x" },
    ]);
    expect(buttonPayloads(buttons, "a1")).toEqual(["appt:confirm:a1", "appt:reschedule:a1", ""]);
    expect(buttonPayloads("not json", "a1")).toEqual([]);
  });
});
