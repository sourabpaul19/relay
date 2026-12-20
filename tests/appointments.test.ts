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
    expect(at(30)).toEqual({ due: [], send: null });
    expect(at(23.9)).toEqual({ due: [1440], send: 1440 });
    expect(at(23.9, "1440")).toEqual({ due: [], send: null });
    expect(at(1.9, "1440")).toEqual({ due: [120], send: 120 });
  });

  it("sends only the latest one after downtime, and none when it's too late", async () => {
    const { dueReminders } = await import("@/lib/appointments");
    const offsets = [1440, 120];
    // Server was down from the day before until 1h50 before: both are due, only the 2-hour one is sent.
    expect(dueReminders({ startsAt: start, remindersDone: "" }, offsets, new Date(start.getTime() - 1.84 * H))).toEqual({ due: [1440, 120], send: 120 });
    // An hour late: marked done without sending.
    expect(dueReminders({ startsAt: start, remindersDone: "1440" }, offsets, new Date(start.getTime() - 1 * H)).send).toBe(null);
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
