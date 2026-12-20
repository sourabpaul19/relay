import { describe, it } from "node:test";
import { expect } from "./expect";
import { countVars, normalizePhone, parseTags, renderTemplate, serializeTags, validPhone } from "@/lib/util";

describe("phone numbers", () => {
  it("strips formatting and leading zeros/plus", () => {
    expect(normalizePhone("+91 98123-45678")).toBe("919812345678");
  });
  it("validates length", () => {
    expect(validPhone("919812345678")).toBe(true);
    expect(validPhone("12345")).toBe(false);
  });
});

describe("tags", () => {
  it("round-trips and de-duplicates", () => {
    const s = serializeTags(["VIP", "vip", " hot lead "]);
    expect(parseTags(s)).toEqual(parseTags(serializeTags(parseTags(s))));
    expect(parseTags(s).length).toBe(2);
  });
});

describe("templates", () => {
  it("counts the highest variable", () => {
    expect(countVars("Hi {{1}}, order {{2}} ready. {{1}}")).toBe(2);
    expect(countVars("No vars")).toBe(0);
  });
  it("renders variables and leaves missing ones visible", () => {
    expect(renderTemplate("Hi {{1}}, code {{2}}", ["Asha"])).toBe("Hi Asha, code {{2}}");
  });
});
