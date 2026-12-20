// Vercel support: storage paths and limits, Blob keys, and the cron route's secret check.
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { expect } from "./expect";
import { blobKey, isBlobKey, newPath, saveFile, uploadProblem, usesBlob, MAX_UPLOAD_BYTES } from "@/lib/storage";

const saved = { ...process.env };
afterEach(() => {
  for (const k of ["VERCEL", "BLOB_READ_WRITE_TOKEN", "CRON_SECRET", "REDIS_URL"]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("storage paths", () => {
  it("puts files under the workspace and month with the right extension", () => {
    const p = newPath("ws1", "audio/ogg; codecs=opus", "note.ogg");
    assert.match(p, /^ws1\/\d{4}-\d{2}\/[0-9a-f]{24}\.ogg$/);
    assert.match(newPath("ws1", "application/vnd.ms-excel", "Sheet.xls"), /\.xls$/);
    assert.match(newPath("ws1", "application/x-unknown", ""), /\.bin$/);
  });
  it("marks Blob keys apart from disk paths", () => {
    expect(isBlobKey(blobKey("ws1/2026-12/a.jpg"))).toBe(true);
    expect(isBlobKey("ws1/2026-12/a.jpg")).toBe(false);
  });
  it("uses Blob only when a token is set", () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(usesBlob()).toBe(false);
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_x";
    expect(usesBlob()).toBe(true);
  });
  it("refuses to write to Vercel's temporary disk", async () => {
    process.env.VERCEL = "1";
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await assert.rejects(saveFile("ws1", Buffer.from("x"), "text/plain"), /File storage isn't set up/);
  });
});

describe("upload limits", () => {
  it("accepts what WhatsApp can send", () => {
    expect(uploadProblem("image/jpeg", 1000)).toBe(null);
    expect(uploadProblem("application/vnd.openxmlformats-officedocument.wordprocessingml.document", 1000)).toBe(null);
    expect(uploadProblem("video/mp4", MAX_UPLOAD_BYTES)).toBe(null);
  });
  it("refuses other types and oversize files", () => {
    expect(uploadProblem("application/x-msdownload", 10)).toContain("WhatsApp supports");
    expect(uploadProblem("video/mp4", MAX_UPLOAD_BYTES + 1)).toContain("16 MB");
    expect(uploadProblem("image/png", 6 * 1024 * 1024)).toContain("5 MB");
  });
});

describe("cron route", () => {
  const call = async (auth?: string) => {
    const { GET } = await import("@/app/api/cron/route");
    return GET(new Request("http://x/api/cron", { headers: auth ? { authorization: auth } : {} }));
  };
  it("refuses everyone when no secret is configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer ")).status).toBe(401);
  });
  it("refuses a short secret, a wrong one or none", async () => {
    process.env.CRON_SECRET = "short";
    expect((await call("Bearer short")).status).toBe(401);
    process.env.CRON_SECRET = "a-long-enough-secret-123";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer a-long-enough-secret-124")).status).toBe(401);
  });
});
