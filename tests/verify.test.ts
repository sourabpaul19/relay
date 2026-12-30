import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertVerified, needsVerification } from "@/lib/verify";

const saved = process.env.SMTP_URL;
afterEach(() => {
  if (saved === undefined) delete process.env.SMTP_URL;
  else process.env.SMTP_URL = saved;
});

describe("email confirmation", () => {
  it("holds back unconfirmed people only when email can be sent", () => {
    process.env.SMTP_URL = "smtp://127.0.0.1:1";
    assert.equal(needsVerification({ emailVerified: false }), true);
    assert.equal(needsVerification({ emailVerified: true }), false);
    assert.throws(() => assertVerified({ emailVerified: false }, "invite your team"), /Confirm your email address before you invite your team/);
    assert.doesNotThrow(() => assertVerified({ emailVerified: true }, "invite your team"));
    delete process.env.SMTP_URL;
    assert.equal(needsVerification({ emailVerified: false }), false);
    assert.doesNotThrow(() => assertVerified({ emailVerified: false }, "invite your team"));
  });
});
