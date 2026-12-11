// HoneyBook event-inquiry click log. The success page beacons here after a
// lead form submit. One Blobs record per hit that carries a click id.
//
// FAIL-OPEN CONTRACT — same idea as netlify/edge-functions/go.js.
// The thank-you page does not read this response. Every path returns 204,
// including bad JSON, a missing click id, a preview hostname, and a Blobs
// failure. The worst acceptable outcome is one unlogged inquiry.
//
// Only den1880.co and www.den1880.co write the store. Deploy previews and
// localhost run this same code; a record from one of those would be
// indistinguishable from a real inquiry afterwards. They get 204 and no write.
//
// Store: inquiry-clicks (site-wide, same getStore pattern as go-clicks).
// Key: unix seconds plus a short random suffix. Record: ts, gclid, gbraid,
// wbraid, plus utm_* and referrer when the beacon sent them.
// Hits with no click id are skipped. Records older than 90 days are pruned
// after a successful write (Google's offline import limit).

import { getStore } from "@netlify/blobs";
import {
  STORE_NAME,
  MAX_BODY_BYTES,
  isProdHost,
  buildInquiryRecord,
  recordKey,
  isStaleClick,
} from "../shared/inquiry-clicks.js";

const NO_STORE = { "Cache-Control": "no-store" };

function done() {
  return new Response(null, { status: 204, headers: NO_STORE });
}

async function prune(store, nowSec) {
  const { blobs } = await store.list();
  for (const blob of blobs) {
    let ts;
    try {
      const rec = await store.get(blob.key, { type: "json" });
      ts = rec && rec.ts;
    } catch {
      continue;
    }
    if (!isStaleClick(ts, nowSec)) continue;
    try {
      await store.delete(blob.key);
    } catch {
      // Housekeeping is best-effort. The new hit is already stored.
    }
  }
}

export default async (req) => {
  try {
    if (req.method !== "POST") return done();

    const url = new URL(req.url);
    if (!isProdHost(url.hostname)) return done();

    const declared = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return done();

    const text = await req.text();
    if (!text || text.length > MAX_BODY_BYTES) return done();

    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return done();
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const record = buildInquiryRecord(body, nowSec);
    if (!record) return done();

    const store = getStore(STORE_NAME);
    await store.setJSON(recordKey(nowSec), record);
    try {
      await prune(store, nowSec);
    } catch {
      // The hit is stored. A failed prune must not fail the request.
    }
  } catch {
    // Attribution is expendable. The thank-you page is not.
  }
  return done();
};

export const config = { path: "/inquiry-click" };
