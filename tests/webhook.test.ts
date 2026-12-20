import { describe, it } from "node:test";
import { expect } from "./expect";
import { extract } from "@/lib/webhook";

describe("WhatsApp message extraction", () => {
  it("reads text", () => {
    expect(extract({ type: "text", text: { body: "hello" } } as never)).toMatchObject({ body: "hello", kind: "text" });
  });
  it("reads button replies as text", () => {
    expect(extract({ type: "button", button: { text: "Yes" } } as never)).toMatchObject({ body: "Yes", kind: "text" });
  });
  it("keeps media ids and captions", () => {
    const r = extract({ type: "image", image: { id: "m1", mime_type: "image/jpeg", caption: "cake" } } as never);
    expect(r.body).toBe("cake");
    expect(r.kind).toBe("media");
    expect(r.media?.waMediaId).toBe("m1");
  });
  it("labels documents without a caption", () => {
    const r = extract({ type: "document", document: { id: "d1", filename: "menu.pdf" } } as never);
    expect(r.body).toContain("menu.pdf");
  });
});
