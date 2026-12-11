import assert from "node:assert/strict";
import test from "node:test";
import writeHandler from "../netlify/functions/inquiry-click.mjs";
import readHandler, { loadInquiryClicks } from "../netlify/functions/inquiry-feed-clicks.mjs";

const AUTH_ENV = ["INQUIRY_FEED_USER", "INQUIRY_FEED_PASS", "FEED_USER", "FEED_PASS"];

function authHeader(user, pass) {
  return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

async function withAuthEnv(values, fn) {
  const prev = AUTH_ENV.map((name) => [name, process.env[name]]);
  for (const name of AUTH_ENV) {
    if (Object.hasOwn(values, name)) process.env[name] = values[name];
    else delete process.env[name];
  }
  try {
    return await fn();
  } finally {
    for (const [name, value] of prev) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function feedRequest(user, pass) {
  const headers = user === undefined ? {} : { authorization: authHeader(user, pass) };
  return new Request("https://den1880.co/inquiry-feed-clicks", { headers });
}

async function assertRejected(res, envConfigured) {
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.reason, "auth-failed");
  assert.deepEqual(body.envConfigured, envConfigured);
  return body;
}

// A credential that passes the gate reaches the blob store. These tests have
// no Netlify blobs context, so acceptance is a 502 from the store. A live
// store would be 200; either status means the Basic check succeeded.
async function assertAccepted(res) {
  const body = await res.json();
  if (res.status === 502) {
    assert.equal(body.reason, "click-store-unavailable");
    return body;
  }
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  return body;
}

function assertNoCredentialLeak(body, secrets) {
  const raw = JSON.stringify(body);
  for (const secret of secrets) {
    assert.equal(raw.includes(secret), false);
  }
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

test("the feed refuses callers who do not send the active Basic credentials", async () => {
  const configured = {
    INQUIRY_FEED_USER: false,
    INQUIRY_FEED_PASS: false,
    FEED_USER: true,
    FEED_PASS: true,
  };
  await withAuthEnv({ FEED_USER: "reader", FEED_PASS: "secret" }, async () => {
    const missing = await assertRejected(await readHandler(feedRequest()), configured);
    assertNoCredentialLeak(missing, ["reader", "secret"]);

    const wrong = await assertRejected(
      await readHandler(feedRequest("reader", "nope")),
      configured,
    );
    assertNoCredentialLeak(wrong, ["reader", "secret", "nope"]);
  });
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
  const configured = {
    INQUIRY_FEED_USER: false,
    INQUIRY_FEED_PASS: false,
    FEED_USER: false,
    FEED_PASS: false,
  };
  await withAuthEnv({}, async () => {
    const body = await assertRejected(await readHandler(feedRequest("reader", "secret")), configured);
    assertNoCredentialLeak(body, ["reader", "secret"]);
  });
});

test("INQUIRY_FEED_USER and INQUIRY_FEED_PASS take precedence over the feed pair", async () => {
  const configured = {
    INQUIRY_FEED_USER: true,
    INQUIRY_FEED_PASS: true,
    FEED_USER: true,
    FEED_PASS: true,
  };
  const secrets = ["inquiry-reader", "inquiry-secret", "feed-reader", "feed-secret"];
  await withAuthEnv({
    INQUIRY_FEED_USER: "inquiry-reader",
    INQUIRY_FEED_PASS: "inquiry-secret",
    FEED_USER: "feed-reader",
    FEED_PASS: "feed-secret",
  }, async () => {
    const accepted = await assertAccepted(await readHandler(feedRequest("inquiry-reader", "inquiry-secret")));
    assertNoCredentialLeak(accepted, secrets);

    const feedPair = await assertRejected(
      await readHandler(feedRequest("feed-reader", "feed-secret")),
      configured,
    );
    assertNoCredentialLeak(feedPair, secrets);

    const wrong = await assertRejected(
      await readHandler(feedRequest("inquiry-reader", "nope")),
      configured,
    );
    assertNoCredentialLeak(wrong, [...secrets, "nope"]);

    const missing = await assertRejected(await readHandler(feedRequest()), configured);
    assertNoCredentialLeak(missing, secrets);
  });
});

test("the feed falls back to FEED_USER and FEED_PASS unless both inquiry vars are non-empty", async () => {
  const feedOnly = {
    INQUIRY_FEED_USER: false,
    INQUIRY_FEED_PASS: false,
    FEED_USER: true,
    FEED_PASS: true,
  };
  await withAuthEnv({
    INQUIRY_FEED_USER: "",
    INQUIRY_FEED_PASS: "",
    FEED_USER: "feed-reader",
    FEED_PASS: "feed-secret",
  }, async () => {
    await assertAccepted(await readHandler(feedRequest("feed-reader", "feed-secret")));
    await assertRejected(await readHandler(feedRequest("feed-reader", "nope")), feedOnly);
  });

  const userOnly = {
    INQUIRY_FEED_USER: true,
    INQUIRY_FEED_PASS: false,
    FEED_USER: true,
    FEED_PASS: true,
  };
  await withAuthEnv({
    INQUIRY_FEED_USER: "inquiry-reader",
    FEED_USER: "feed-reader",
    FEED_PASS: "feed-secret",
  }, async () => {
    await assertAccepted(await readHandler(feedRequest("feed-reader", "feed-secret")));
    await assertRejected(
      await readHandler(feedRequest("inquiry-reader", "feed-secret")),
      userOnly,
    );
  });

  const passOnly = {
    INQUIRY_FEED_USER: false,
    INQUIRY_FEED_PASS: true,
    FEED_USER: true,
    FEED_PASS: true,
  };
  await withAuthEnv({
    INQUIRY_FEED_PASS: "inquiry-secret",
    FEED_USER: "feed-reader",
    FEED_PASS: "feed-secret",
  }, async () => {
    await assertAccepted(await readHandler(feedRequest("feed-reader", "feed-secret")));
    await assertRejected(
      await readHandler(feedRequest("feed-reader", "inquiry-secret")),
      passOnly,
    );
  });
});
