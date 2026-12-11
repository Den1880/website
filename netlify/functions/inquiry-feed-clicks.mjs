// Read-only feed of HoneyBook event-inquiry click logs, for the offline
// conversion parser. Companion to /inquiry-click, the same split as
// /go/* (write) and /optix-feed-clicks (read).
//
// Auth: INQUIRY_FEED_USER / INQUIRY_FEED_PASS when both are non-empty.
// Otherwise FEED_USER / FEED_PASS, the Basic Auth pair /optix-feed-clicks
// already uses, so existing deploys keep working until the inquiry pair is
// set in Netlify. Bad or missing credentials return 403 (not 401) so
// browsers do not pop a credential dialog. The parser sends the Basic
// header itself.
//
// A store failure is 502 with ok:false. An empty log is 200 with ok:true and
// clicks:[]. Those are different: an empty list means "no click id in the
// last 90 days", a 502 means "do not treat this as zero".
//
// Records older than 90 days are deleted on read, same housekeeping as
// /optix-feed-clicks. The response includes gclid, gbraid and wbraid because
// the parser has to join them. The endpoint is useless without the ids.
// It stays behind Basic Auth: the inquiry pair when that pair is configured,
// otherwise the Optix feed password.

import { getStore } from "@netlify/blobs";
import {
  STORE_NAME,
  isStaleClick,
  basicAuthOk,
  publicClick,
} from "../shared/inquiry-clicks.js";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function envPresent(value) {
  return typeof value === "string" && value.length > 0;
}

// The inquiry pair wins only when both values are set. One of the two, or
// empty strings, falls through to FEED_USER / FEED_PASS.
function inquiryFeedAuth() {
  const inquiryUser = process.env.INQUIRY_FEED_USER;
  const inquiryPass = process.env.INQUIRY_FEED_PASS;
  const feedUser = process.env.FEED_USER;
  const feedPass = process.env.FEED_PASS;
  const inquiryReady = envPresent(inquiryUser) && envPresent(inquiryPass);
  return {
    user: inquiryReady ? inquiryUser : feedUser,
    pass: inquiryReady ? inquiryPass : feedPass,
    envConfigured: {
      INQUIRY_FEED_USER: envPresent(inquiryUser),
      INQUIRY_FEED_PASS: envPresent(inquiryPass),
      FEED_USER: envPresent(feedUser),
      FEED_PASS: envPresent(feedPass),
    },
  };
}

export async function loadInquiryClicks(store, nowSec) {
  const { blobs } = await store.list();
  const out = [];
  const stale = [];

  for (const blob of blobs) {
    let rec;
    try {
      rec = await store.get(blob.key, { type: "json" });
    } catch {
      continue;
    }
    if (!rec || !rec.ts) continue;
    if (isStaleClick(rec.ts, nowSec)) {
      stale.push(blob.key);
      continue;
    }
    if (!rec.gclid && !rec.gbraid && !rec.wbraid) continue;
    out.push(publicClick(rec, blob.key));
  }

  for (const key of stale) {
    try {
      await store.delete(key);
    } catch {
      // best effort
    }
  }

  out.sort((a, b) => b.ts - a.ts);
  return out;
}

export default async (req) => {
  const { user, pass, envConfigured } = inquiryFeedAuth();
  const auth = req.headers.get("authorization") || "";
  if (!basicAuthOk(auth, user, pass)) {
    return json(403, {
      ok: false,
      reason: "auth-failed",
      envConfigured,
    });
  }

  try {
    const clicks = await loadInquiryClicks(getStore(STORE_NAME), Math.floor(Date.now() / 1000));
    return json(200, { ok: true, count: clicks.length, clicks });
  } catch {
    return json(502, { ok: false, reason: "click-store-unavailable" });
  }
};

export const config = { path: "/inquiry-feed-clicks" };
