import { describe, it } from "node:test";
import { expect } from "./expect";

const ws = { id: "ws1", name: "Bloom Bakery", timezone: "Asia/Kolkata" };
const task = (title: string, contactName: string) => ({ id: title, title, contactName, contactId: "c1", dueAt: new Date("2026-12-19T15:30:00Z"), workspace: ws });

describe("staff follow-up reminders on WhatsApp", () => {
  it("writes one reminder, or a list for several", async () => {
    const { reminderText } = await import("@/lib/staffWhatsApp");
    const one = reminderText("Priya", [task("Send price quote", "Ananya Gupta")], ws.timezone, "https://x/go");
    expect(one.includes("*Send price quote*")).toBe(true);
    expect(one.includes("Customer: Ananya Gupta")).toBe(true);
    expect(one.includes("9:00 pm")).toBe(true); // shown in the workspace's timezone
    const many = reminderText("Priya", Array.from({ length: 12 }, (_, i) => task(`Task ${i}`, `C${i}`)), ws.timezone, "https://x/go");
    expect(many.includes("12 follow-ups are due")).toBe(true);
    expect(many.includes("• +2 more")).toBe(true);
  });

  it("fills template variables without line breaks, padding missing ones", async () => {
    const { reminderParams } = await import("@/lib/staffWhatsApp");
    const p = reminderParams("Priya", [task("Call\nback   soon", "Ananya")], ws.timezone, "https://x/go", 5);
    expect(p.length).toBe(5);
    expect(p[1]).toBe("Call back soon");
    expect(p.every((v) => !/[\n\t]/.test(v) && v.length > 0)).toBe(true);
    expect(reminderParams("Priya", [task("A", "B")], ws.timezone, "l", 7).slice(5)).toEqual(["-", "-"]);
    const many = reminderParams("Priya", [task("A", "Same"), task("B", "Same")], ws.timezone, "l", 3);
    expect(many[1]).toBe("2 follow-ups (A; B)");
    expect(many[2]).toBe("Same");
  });

  it("only logs the reminder when the workspace isn't connected to WhatsApp", async () => {
    const { sendStaffReminder } = await import("@/lib/staffWhatsApp");
    const realLog = console.log;
    const logged: string[] = [];
    console.log = (s: string) => logged.push(s);
    try {
      const r = await sendStaffReminder(
        { ...ws, staffTemplateId: null, waPhoneNumberId: null, waAccessToken: null, waBusinessAccountId: null },
        { name: "Priya Sharma", phone: "919800000000" },
        [task("Send price quote", "Ananya")]
      );
      expect(r.mode).toBe("sandbox");
    } finally {
      console.log = realLog;
    }
    expect(logged.join("").includes("To: +919800000000")).toBe(true);
  });
});

describe("WhatsApp morning summary for staff", () => {
  const now = new Date("2026-12-20T02:45:00Z"); // 8:15 AM in India
  const items = [
    { title: "Call Kavya", contactName: "Kavya Nair", dueAt: new Date("2026-12-19T16:30:00Z") }, // yesterday 10 PM: overdue
    { title: "Send quote", contactName: "Neha Kapoor", dueAt: new Date("2026-12-20T10:30:00Z") }, // 4 PM today
    { title: "Confirm order", contactName: "Neha Kapoor", dueAt: new Date("2026-12-20T12:00:00Z") },
  ];

  it("lists overdue first, then today's, with counts", async () => {
    const { summaryText } = await import("@/lib/staffWhatsApp");
    const text = summaryText("Priya", "Bloom Bakery", items, now, "Asia/Kolkata", "https://x/go", false);
    expect(text.startsWith("☀️ *Good morning, Priya*")).toBe(true);
    expect(text.includes("Your follow-ups for today: 1 overdue, 2 due today")).toBe(true);
    expect(text.indexOf("🔴 Call Kavya") < text.indexOf("🕘 Send quote")).toBe(true);
    expect(text.includes("🕘 Send quote (Neha Kapoor) · 4:00 pm")).toBe(true);
    expect(summaryText("Priya", "Bloom Bakery", items, now, "Asia/Kolkata", "l", true).includes("today in Bloom Bakery")).toBe(true);
  });

  it("fills the reminder template with a one-line summary", async () => {
    const { summaryParams } = await import("@/lib/staffWhatsApp");
    const p = summaryParams("Priya", items, now, "https://x/go", 5);
    expect(p).toEqual(["Priya", "3 follow-ups (1 overdue, 2 due today)", "Kavya Nair, Neha Kapoor", "today", "https://x/go"]);
    const many = summaryParams("Priya", ["A", "B", "C", "D", "E"].map((n) => ({ title: n, contactName: n, dueAt: now })), now, "l", 3);
    expect(many[2]).toBe("A, B and 3 more");
  });
});
