// Read-only feed of HoneyBook event-inquiry click logs, for the offline
// conversion parser. Companion to /inquiry-click, the same split as
// /go/* (write) and /optix-feed-clicks (read).
//
// Auth: FEED_USER / FEED_PASS, the Basic Auth pair /optix-feed-clicks already
// uses. No new environment variables. Bad or missing credentials return 403
// (not 401) so browsers do not pop a credential dialog. The parser sends the
// Basic header itself.
//
// A store failure is 502 with ok:false. An empty log is 200 with ok:true and
// clicks:[]. Those are different: an empty list means "no click id in the
// last 90 days", a 502 means "do not treat this as zero".
//
// Records older than 90 days are deleted on read, same housekeeping as
// /optix-feed-clicks. The response includes gclid, gbraid and wbraid because
// the parser has to join them. The endpoint is useless without the ids, and
// it is behind the same password as the Optix feed.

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
  const user = process.env.FEED_USER;
  const pass = process.env.FEED_PASS;
  const auth = req.headers.get("authorization") || "";
  if (!basicAuthOk(auth, user, pass)) {
    return json(403, {
      ok: false,
      reason: "auth-failed",
      envConfigured: { FEED_USER: !!user, FEED_PASS: !!pass },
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
