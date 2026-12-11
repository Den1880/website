import assert from "node:assert/strict";
import test from "node:test";
import writeHandler from "../netlify/functions/inquiry-click.mjs";
import readHandler, { loadInquiryClicks } from "../netlify/functions/inquiry-feed-clicks.mjs";

function authHeader(user, pass) {
  return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

test("preview and localhost posts do not throw and do not claim an error", async () => {
  for (const origin of [
    "https://deploy-preview-140--den1880.netlify.app",
    "http://localhost:8888",
    "http://127.0.0.1:8765",
  ]) {
    const res = await writeHandler(new Request(`${origin}/inquiry-click`, {
      method: "POST",
      body: JSON.stringify({ gclid: "TEST123" }),
    }));
    assert.equal(res.status, 204);
  }
});

test("a production post with no click id is still 204", async () => {
  const res = await writeHandler(new Request("https://den1880.co/inquiry-click", {
    method: "POST",
    body: JSON.stringify({ referrer: "https://den1880.co/eventinquiry" }),
  }));
  assert.equal(res.status, 204);
});

test("the feed refuses callers who do not send FEED_USER and FEED_PASS", async () => {
  const prevUser = process.env.FEED_USER;
  const prevPass = process.env.FEED_PASS;
  process.env.FEED_USER = "reader";
  process.env.FEED_PASS = "secret";
  try {
    const missing = await readHandler(new Request("https://den1880.co/inquiry-feed-clicks"));
    assert.equal(missing.status, 403);
    const body = await missing.json();
    assert.equal(body.ok, false);
    assert.equal(body.reason, "auth-failed");
    assert.equal(body.envConfigured.FEED_USER, true);
    assert.equal(body.envConfigured.FEED_PASS, true);

    const wrong = await readHandler(new Request("https://den1880.co/inquiry-feed-clicks", {
      headers: { authorization: authHeader("reader", "nope") },
    }));
    assert.equal(wrong.status, 403);
  } finally {
    if (prevUser === undefined) delete process.env.FEED_USER;
    else process.env.FEED_USER = prevUser;
    if (prevPass === undefined) delete process.env.FEED_PASS;
    else process.env.FEED_PASS = prevPass;
  }
});

test("loadInquiryClicks returns recent hits and drops ones past 90 days", async () => {
  const now = 2_000_000_000;
  const fresh = { ts: now - 60, gclid: "NEW", gbraid: "", wbraid: "", utm_source: "google" };
  const old = { ts: now - 91 * 24 * 3600, gclid: "OLD", gbraid: "", wbraid: "" };
  const deleted = [];
  const store = {
    async list() {
      return { blobs: [{ key: "fresh-key" }, { key: "old-key" }] };
    },
    async get(key) {
      return key === "fresh-key" ? fresh : old;
    },
    async delete(key) {
      deleted.push(key);
    },
  };
  const clicks = await loadInquiryClicks(store, now);
  assert.deepEqual(clicks, [{
    key: "fresh-key",
    ts: fresh.ts,
    gclid: "NEW",
    gbraid: "",
    wbraid: "",
    utm_source: "google",
  }]);
  assert.deepEqual(deleted, ["old-key"]);
});

test("an unconfigured feed fails closed", async () => {
  const prevUser = process.env.FEED_USER;
  const prevPass = process.env.FEED_PASS;
  delete process.env.FEED_USER;
  delete process.env.FEED_PASS;
  try {
    const res = await readHandler(new Request("https://den1880.co/inquiry-feed-clicks", {
      headers: { authorization: authHeader("reader", "secret") },
    }));
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.envConfigured.FEED_USER, false);
    assert.equal(body.envConfigured.FEED_PASS, false);
  } finally {
    if (prevUser === undefined) delete process.env.FEED_USER;
    else process.env.FEED_USER = prevUser;
    if (prevPass === undefined) delete process.env.FEED_PASS;
    else process.env.FEED_PASS = prevPass;
  }
});
