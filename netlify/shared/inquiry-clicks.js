// Shared rules for the HoneyBook event-inquiry click log.
//
// /inquiry-click writes one record per success-page hit.
// /inquiry-feed-clicks reads them back for the offline-conversion parser.
// Both follow the go.js / optix-feed-clicks split: production hostnames only
// on the write, Basic Auth (FEED_USER / FEED_PASS) on the read, 90-day prune.

export const PROD_HOSTS = new Set(["den1880.co", "www.den1880.co"]);
export const STORE_NAME = "inquiry-clicks";
export const GCLID_MAX_AGE_SEC = 90 * 24 * 3600;
export const MAX_BODY_BYTES = 4096;
export const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];

export function isProdHost(hostname) {
  return PROD_HOSTS.has(String(hostname || "").toLowerCase());
}

// Same token shape the page script accepts. Anything else is dropped, not stored.
export function cleanClickId(value) {
  const s = String(value ?? "").trim();
  return /^[A-Za-z0-9._-]{1,200}$/.test(s) ? s : "";
}

export function cleanMeta(value) {
  const s = String(value ?? "").trim();
  if (!s || s.length > 500) return "";
  if (/[\u0000-\u001F\u007F]/.test(s)) return "";
  return s;
}

// null means "do not store" — a hit with no click id can never be uploaded.
// ts is the server clock. The client timestamp is not trusted for the join.
export function buildInquiryRecord(body, nowSec) {
  const src = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const record = {
    ts: nowSec,
    gclid: cleanClickId(src.gclid),
    gbraid: cleanClickId(src.gbraid),
    wbraid: cleanClickId(src.wbraid),
  };
  if (!record.gclid && !record.gbraid && !record.wbraid) return null;
  for (const key of UTM_PARAMS) {
    const v = cleanMeta(src[key]);
    if (v) record[key] = v;
  }
  const referrer = cleanMeta(src.referrer);
  if (referrer) record.referrer = referrer;
  return record;
}

export function recordKey(ts) {
  return `${ts}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isStaleClick(ts, nowSec) {
  const n = Number(ts);
  return !Number.isFinite(n) || n < nowSec - GCLID_MAX_AGE_SEC;
}

// Same comparison as /optix-feed-clicks. Missing env vars fail closed (403),
// so an unconfigured preview cannot leak the log. Not a 401: that would pop
// a browser credential dialog. Google-side and parser callers send Basic
// proactively.
export function basicAuthOk(authorizationHeader, user, pass) {
  if (!user || !pass) return false;
  const expected = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  return (authorizationHeader || "") === expected;
}

export function publicClick(rec, key) {
  const out = {
    key,
    ts: rec.ts,
    gclid: rec.gclid || "",
    gbraid: rec.gbraid || "",
    wbraid: rec.wbraid || "",
  };
  for (const name of UTM_PARAMS) {
    if (rec[name]) out[name] = rec[name];
  }
  if (rec.referrer) out.referrer = rec.referrer;
  return out;
}
