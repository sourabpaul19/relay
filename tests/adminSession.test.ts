import { describe, it } from "node:test";
import { expect } from "./expect";
import { readSession, signSession } from "@/lib/token";

describe("separate admin and customer sessions", () => {
  it("reads a customer token only as a customer session", async () => {
    const t = await signSession("u1", 0);
    expect((await readSession(t))?.uid).toBe("u1");
    expect(await readSession(t, "admin")).toBe(null);
  });
  it("reads an admin token only as an admin session", async () => {
    const t = await signSession("a1", 2, "admin");
    expect(await readSession(t, "admin")).toEqual({ uid: "a1", sv: 2 });
    expect(await readSession(t)).toBe(null);
  });
  it("rejects tampered and missing tokens", async () => {
    const t = await signSession("a1", 0, "admin");
    // Change one character in the middle of the signature (the last characters can carry unused bits).
    const i = t.length - 10;
    const tampered = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(await readSession(tampered, "admin")).toBe(null);
    expect(await readSession(undefined, "admin")).toBe(null);
  });
});
