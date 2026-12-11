import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");

const SOURCE = fs.readFileSync(new URL("../assets/js/den-click-id.js", import.meta.url), "utf8");
const BEACON = fs.readFileSync(new URL("../assets/js/den-inquiry-beacon.js", import.meta.url), "utf8");

function cookieJar(initial) {
  const jar = new Map(initial || []);
  return {
    get() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set(value) {
      const pair = String(value).split(";")[0];
      const eq = pair.indexOf("=");
      jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1));
    },
    raw: jar,
  };
}

function runClickId({ search = "", hash = "", pathname = "/weddings/", cookie = [], hasForm = false, protocol = "https:" }) {
  const jar = cookieJar(cookie);
  const location = { search, hash, pathname, protocol };
  const replaced = [];
  const history = {
    state: { kept: true },
    replaceState(state, _title, url) {
      replaced.push({ state, url });
      const q = url.indexOf("?");
      const h = url.indexOf("#");
      location.pathname = q === -1 ? url.slice(0, h === -1 ? undefined : h) : url.slice(0, q);
      location.search = q === -1 ? "" : url.slice(q, h === -1 ? undefined : h);
      location.hash = h === -1 ? "" : url.slice(h);
    },
  };
  const document = {
    get cookie() { return jar.get(); },
    set cookie(v) { jar.set(v); },
    querySelector(sel) {
      if (sel === '[class^="hb-p-"]') return hasForm ? { className: "hb-p-672a801c7adef60019dbea18-3" } : null;
      return null;
    },
    addEventListener() {},
    documentElement: {},
  };
  const sandbox = {
    location,
    document,
    history,
    URLSearchParams,
    window: {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(SOURCE, sandbox, { filename: "den-click-id.js" });
  return { location, replaced, cookie: jar.raw, restore: sandbox.denRestoreHoneyBookGclid };
}

test("landing with a click id writes the cookie and does not rewrite the address", () => {
  const page = runClickId({
    search: "?utm_source=google&gclid=FROMADS",
    pathname: "/weddings/",
    hasForm: true,
  });
  assert.equal(page.cookie.get("_den_gclid"), encodeURIComponent("FROMADS"));
  assert.equal(page.replaced.length, 0);
  assert.equal(page.location.search, "?utm_source=google&gclid=FROMADS");
});

test("a later form page copies the saved gclid onto the address", () => {
  const page = runClickId({
    search: "?utm_source=google&utm_medium=cpc",
    hash: "#inquiry",
    pathname: "/weddings/ceremony",
    cookie: [["_den_gclid", encodeURIComponent("TEST123")]],
    hasForm: true,
  });
  assert.equal(page.replaced.length, 1);
  assert.equal(page.replaced[0].state.kept, true);
  assert.equal(page.replaced[0].url, "/weddings/ceremony?utm_source=google&utm_medium=cpc&gclid=TEST123#inquiry");
  assert.equal(page.location.search, "?utm_source=google&utm_medium=cpc&gclid=TEST123");
  assert.equal(page.location.hash, "#inquiry");
});

test("an address that already has gclid is left alone", () => {
  const page = runClickId({
    search: "?gclid=KEEPME",
    cookie: [["_den_gclid", encodeURIComponent("OTHER")]],
    hasForm: true,
  });
  assert.equal(page.replaced.length, 0);
  assert.equal(page.location.search, "?gclid=KEEPME");
  assert.equal(decodeURIComponent(page.cookie.get("_den_gclid")), "KEEPME");
});

test("no placement div means no address change, including on the homepage", () => {
  const home = runClickId({
    pathname: "/",
    search: "",
    cookie: [["_den_gclid", "TEST123"]],
    hasForm: false,
  });
  assert.equal(home.replaced.length, 0);
  home.restore();
  assert.equal(home.replaced.length, 0);
});

test("a cookie that is not a click id is not copied onto the address", () => {
  const page = runClickId({
    pathname: "/eventinquiry",
    cookie: [["_den_gclid", encodeURIComponent("bad id&x=1")]],
    hasForm: true,
  });
  assert.equal(page.replaced.length, 0);
  assert.equal(page.location.search, "");
});

test("a page view with no click id does not wipe a cookie saved earlier", () => {
  const page = runClickId({
    pathname: "/memberships",
    search: "",
    cookie: [["_den_gclid", "KEEP"], ["_den_wbraid", "WB"]],
    hasForm: false,
  });
  assert.equal(page.cookie.get("_den_gclid"), "KEEP");
  assert.equal(page.cookie.get("_den_wbraid"), "WB");
});

function runBeacon({ hostname, search = "", hash = "", cookie = [], referrer = "", sendBeacon }) {
  const jar = cookieJar(cookie);
  const calls = [];
  const location = { hostname, search, hash, pathname: "/event-inquiry-success" };
  const sandbox = {
    location,
    document: {
      get cookie() { return jar.get(); },
      set cookie(v) { jar.set(v); },
      referrer,
    },
    navigator: {
      sendBeacon: sendBeacon === undefined ? undefined : (...args) => {
        calls.push(args);
        return sendBeacon;
      },
    },
    fetch: (...args) => {
      calls.push(["fetch", ...args]);
      return Promise.resolve();
    },
    URLSearchParams,
    Blob,
    window: {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(BEACON, sandbox, { filename: "den-inquiry-beacon.js" });
  return calls;
}

test("beacon stays silent off the production hosts", () => {
  for (const hostname of ["localhost", "127.0.0.1", "deploy-preview-9--den1880.netlify.app"]) {
    const calls = runBeacon({
      hostname,
      search: "?gclid=TEST123",
      sendBeacon: true,
    });
    assert.equal(calls.length, 0, hostname);
  }
});

test("beacon posts address click ids first, then cookies, and falls back to fetch", () => {
  const calls = runBeacon({
    hostname: "den1880.co",
    search: "?gclid=FROMURL&utm_source=google&utm_medium=cpc",
    cookie: [["_den_gclid", "FROMCOOKIE"], ["_den_gbraid", "GB1"]],
    referrer: "https://den1880.co/weddings/",
    sendBeacon: false,
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "/inquiry-click");
  const posted = JSON.parse(calls[1][2].body);
  assert.equal(posted.gclid, "FROMURL");
  assert.equal(posted.gbraid, "GB1");
  assert.equal(posted.wbraid, "");
  assert.equal(posted.utm_source, "google");
  assert.equal(posted.utm_medium, "cpc");
  assert.equal(posted.referrer, "https://den1880.co/weddings/");
  assert.equal(typeof posted.ts, "number");
  assert.equal(calls[1][0], "fetch");
  assert.equal(calls[1][2].keepalive, true);
  assert.equal(calls[1][2].method, "POST");
});

test("beacon does not post when no click id survived", () => {
  const calls = runBeacon({
    hostname: "www.den1880.co",
    search: "?utm_source=google",
    sendBeacon: true,
  });
  assert.equal(calls.length, 0);
});

test("the ten HoneyBook pages restore gclid before the placement script loads", () => {
  const pages = [
    "eventinquiry.html",
    "private-events.html",
    "weddings/index.html",
    "weddings/capacity.html",
    "weddings/ceremony.html",
    "weddings/faq.html",
    "weddings/food-drink.html",
    "weddings/micro-weddings.html",
    "weddings/rehearsal.html",
    "weddings/reviews.html",
  ];
  for (const rel of pages) {
    const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const clickId = html.indexOf("/assets/js/den-click-id.js");
    const div = html.indexOf('class="hb-p-');
    const restore = html.indexOf("denRestoreHoneyBookGclid()");
    const loader = html.indexOf("placement-controller.min.js");
    assert.ok(clickId > -1 && div > clickId, rel);
    assert.ok(restore > div, rel);
    assert.ok(loader > restore, rel);
  }
  const home = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.equal(home.includes("denRestoreHoneyBookGclid"), false);
  assert.equal(home.includes("<title>Events - Work - Wellness, Uptown Waterloo | Den 1880</title>"), true);
  const success = fs.readFileSync(path.join(ROOT, "event-inquiry-success.html"), "utf8");
  assert.ok(success.includes("/assets/js/den-inquiry-beacon.js"));
  assert.equal(success.includes("denRestoreHoneyBookGclid"), false);
});

test("a successful sendBeacon does not also fetch", () => {
  const calls = runBeacon({
    hostname: "den1880.co",
    cookie: [["_den_wbraid", "WB9"]],
    sendBeacon: true,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "/inquiry-click");
});
