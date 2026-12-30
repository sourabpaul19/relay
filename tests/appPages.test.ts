import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { NextRequest } from "next/server";
import { APP_PAGES, isAppPage } from "@/lib/appPages";
import { proxy } from "../proxy";
import robots from "../app/robots";
import sitemap from "../app/sitemap";

const visit = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

describe("signed-out visitors", () => {
  it("lists every page of the customer app", () => {
    const dirs = readdirSync("app/(app)", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    assert.deepEqual([...dirs, "go", "welcome"].sort(), [...APP_PAGES].sort());
  });
  it("matches whole path parts only", () => {
    assert.equal(isAppPage("/inbox/123"), true);
    assert.equal(isAppPage("/inboxes"), false);
    assert.equal(isAppPage("/"), false);
  });
  it("sends app pages to sign-in and comes back afterwards", async () => {
    const r = await visit("/inbox?c=1");
    assert.equal(r.status, 307);
    assert.equal(new URL(r.headers.get("location")!).searchParams.get("next"), "/inbox?c=1");
    assert.match((await visit("/admin/users")).headers.get("location")!, /\/admin\/login$/);
  });
  it("lets public files and unknown addresses through, but never the API", async () => {
    for (const p of ["/sitemap.xml", "/icon", "/apple-icon", "/opengraph-image", "/verify-email?token=x", "/no-such-page"]) {
      assert.equal((await visit(p)).headers.get("location"), null, p);
    }
    assert.equal((await visit("/api/no-such-route")).status, 401);
    assert.equal((await visit("/api/me/password")).status, 401);
  });
});

describe("search engine files", () => {
  it("lists only public pages in the sitemap", () => {
    for (const { url } of sitemap()) assert.equal(isAppPage(new URL(url).pathname), false, url);
    assert.match(String(robots().sitemap), /^https?:\/\/.+\/sitemap\.xml$/);
  });
});
