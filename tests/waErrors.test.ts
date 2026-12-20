import { describe, it } from "node:test";
import { expect } from "./expect";
import { describeWaError, explainWaError, waErrorCode } from "@/lib/waErrors";
import { statusErrorText } from "@/lib/messaging";

describe("WhatsApp error explanations", () => {
  it("finds Meta's code in its error text", () => {
    expect(waErrorCode("(#131030) Recipient phone number not in allowed list")).toBe(131030);
    expect(waErrorCode("Error 131047: Re-engagement message")).toBe(131047);
    expect(waErrorCode("Something odd happened")).toBe(null);
    expect(waErrorCode(null)).toBe(null);
  });
  it("explains the test-number allowed list error", () => {
    const e = explainWaError("(#131030) Recipient phone number not in allowed list");
    expect(e?.title).toContain("allowed list");
    expect(e?.help).toContain("API Setup");
  });
  it("explains the 24-hour window and missing templates", () => {
    expect(explainWaError("(#131047) Re-engagement message")?.help).toContain("template");
    expect(explainWaError("(#132001) Template name does not exist in the translation")?.title).toBe("Meta doesn't have this template");
  });
  it("falls back to Meta's text for unknown codes", () => {
    expect(explainWaError("(#999999) Brand new error")).toBe(null);
    expect(describeWaError("(#999999) Brand new error")).toBe("(#999999) Brand new error");
    expect(describeWaError("WhatsApp API error 400")).toBe("WhatsApp API error 400");
  });
  it("gives one line with the code for banners", () => {
    expect(describeWaError("(#190) Error validating access token")).toContain("(WhatsApp error 190)");
  });
  it("keeps the code on delivery failures from the webhook", () => {
    expect(statusErrorText({ code: 131026, title: "Message undeliverable" })).toBe("(#131026) Message undeliverable");
    expect(statusErrorText({ code: 131049, error_data: { details: "(#131049) Held back" } })).toBe("(#131049) Held back");
    expect(statusErrorText({})).toBe("Delivery failed");
  });
});
