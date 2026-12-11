import assert from "node:assert/strict";
import test from "node:test";
import {
  basicAuthOk,
  buildInquiryRecord,
  cleanClickId,
  isProdHost,
  isStaleClick,
  publicClick,
  GCLID_MAX_AGE_SEC,
} from "../netlify/shared/inquiry-clicks.js";

test("production host gate matches go.js", () => {
  assert.equal(isProdHost("den1880.co"), true);
  assert.equal(isProdHost("www.den1880.co"), true);
  assert.equal(isProdHost("WWW.DEN1880.CO"), true);
  assert.equal(isProdHost("deploy-preview-140--den1880.netlify.app"), false);
  assert.equal(isProdHost("localhost"), false);
  assert.equal(isProdHost("127.0.0.1"), false);
  assert.equal(isProdHost(""), false);
});

test("click ids keep the token shape and drop anything else", () => {
  assert.equal(cleanClickId("CjwKCAjw_test-1.2"), "CjwKCAjw_test-1.2");
  assert.equal(cleanClickId("  ABC  "), "ABC");
  assert.equal(cleanClickId(""), "");
  assert.equal(cleanClickId("a&b=c"), "");
  assert.equal(cleanClickId("has space"), "");
  assert.equal(cleanClickId("x".repeat(201)), "");
  assert.equal(cleanClickId(null), "");
});

test("a hit with no click id is not stored", () => {
  assert.equal(buildInquiryRecord({ gclid: "", referrer: "https://den1880.co/weddings/" }, 100), null);
  assert.equal(buildInquiryRecord({ gclid: "bad id" }, 100), null);
  assert.equal(buildInquiryRecord(null, 100), null);
  assert.equal(buildInquiryRecord(["CjwKC"]), null);
});

test("record keeps click ids, server time, utm and referrer", () => {
  const rec = buildInquiryRecord(
    {
      gclid: "GCLID1",
      gbraid: "nope id",
      wbraid: "WB1",
      ts: 1,
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "weddings",
      utm_term: "",
      referrer: "https://den1880.co/weddings/?gclid=GCLID1",
      email: "person@example.com",
    },
    1_700_000_000
  );
  assert.deepEqual(rec, {
    ts: 1_700_000_000,
    gclid: "GCLID1",
    gbraid: "",
    wbraid: "WB1",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "weddings",
    referrer: "https://den1880.co/weddings/?gclid=GCLID1",
  });
  assert.equal("email" in rec, false);
});

test("stale cutoff is 90 days", () => {
  const now = 2_000_000_000;
  assert.equal(isStaleClick(now - GCLID_MAX_AGE_SEC - 1, now), true);
  assert.equal(isStaleClick(now - GCLID_MAX_AGE_SEC, now), false);
  assert.equal(isStaleClick(now, now), false);
  assert.equal(isStaleClick(undefined, now), true);
});

test("basic auth uses FEED_USER and FEED_PASS and fails closed", () => {
  const header = "Basic " + Buffer.from("reader:secret").toString("base64");
  assert.equal(basicAuthOk(header, "reader", "secret"), true);
  assert.equal(basicAuthOk(header, "reader", "wrong"), false);
  assert.equal(basicAuthOk("", "reader", "secret"), false);
  assert.equal(basicAuthOk(header, "", "secret"), false);
  assert.equal(basicAuthOk(header, undefined, undefined), false);
});

test("public click shape always includes the three ids", () => {
  assert.deepEqual(
    publicClick({ ts: 5, gclid: "G", utm_source: "google", referrer: "https://x" }, "5-ab"),
    { key: "5-ab", ts: 5, gclid: "G", gbraid: "", wbraid: "", utm_source: "google", referrer: "https://x" }
  );
});
