import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { DEST } from "../netlify/shared/optix-rooms.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCE = fs.readFileSync(new URL("../assets/js/den-signup-event.js", import.meta.url), "utf8");
const PAGE = "https://den1880.co/memberships";

function isOptixSignup(url) {
  const parsed = new URL(url);
  return (
    parsed.hostname === "den1880.optixapp.com" &&
    (parsed.pathname === "/signup" || parsed.pathname.startsWith("/signup/"))
  );
}

function boot({ origin = "https://den1880.co", gtag } = {}) {
  const pushed = [];
  const dataLayer = [];
  const nativePush = dataLayer.push.bind(dataLayer);
  dataLayer.push = function push(item) {
    pushed.push(item);
    return nativePush(item);
  };
  const listeners = {};
  const document = {
    addEventListener(type, fn) {
      if (listeners[type]) throw new Error(`second ${type} listener`);
      listeners[type] = fn;
    },
  };
  const sandbox = {
    URL,
    document,
    location: { origin, href: origin + "/memberships" },
    dataLayer,
    pushed,
    listeners,
  };
  sandbox.window = sandbox;
  if (gtag) sandbox.gtag = gtag;
  vm.runInNewContext(SOURCE, sandbox, { filename: "den-signup-event.js" });
  return sandbox;
}

function anchor(href) {
  const resolved = new URL(href, PAGE);
  const node = {
    nodeType: 1,
    href: resolved.href,
    getAttribute(name) {
      return name === "href" ? href : null;
    },
    closest(sel) {
      return sel === "a" ? node : null;
    },
  };
  return node;
}

function activate(page, target, { type = "click", button = 0, defaultPrevented = false, ctrlKey = false } = {}) {
  const event = {
    type,
    target,
    button,
    ctrlKey,
    defaultPrevented,
    preventDefault() {
      throw new Error("preventDefault");
    },
    stopPropagation() {
      throw new Error("stopPropagation");
    },
  };
  page.listeners[type](event);
  return event;
}

function signupEvents(page) {
  return page.pushed.filter((item) => item && item[1] === "signup");
}

function assertSignup(item, slug) {
  assert.equal(Array.isArray(item), false);
  assert.equal(Object.prototype.toString.call(item), "[object Arguments]");
  assert.equal(item[0], "event");
  assert.equal(item[1], "signup");
  assert.equal(item.length, 3);
  assert.equal(item[2].send_to, "G-E89GJNWFFS");
  assert.equal(item[2].go_slug, slug);
  assert.deepEqual(Object.keys(item[2]).sort(), ["go_slug", "send_to"]);
}

test("a /go/signup click queues one gtag signup command and leaves the link alone", () => {
  const page = boot();
  const link = anchor("/go/signup");
  activate(page, link);
  assert.equal(signupEvents(page).length, 1);
  assertSignup(signupEvents(page)[0], "signup");
  assert.equal(link.getAttribute("href"), "/go/signup");
  assert.equal(page.pushed.length, 1);
});

test("one click fires signup once, a second click fires it again", () => {
  const page = boot();
  const link = anchor("/go/club");
  activate(page, link);
  activate(page, link);
  assert.equal(signupEvents(page).length, 2);
  assertSignup(signupEvents(page)[0], "club");
  assertSignup(signupEvents(page)[1], "club");
});

test("a child of the link, a trailing slash, a query, and any case still count", () => {
  const page = boot();
  const link = anchor("/go/Cadence/?gclid=FROMADS#plan");
  const child = { nodeType: 1, closest: (sel) => (sel === "a" ? link : null) };
  activate(page, child);
  assert.equal(signupEvents(page).length, 1);
  assertSignup(signupEvents(page)[0], "cadence");
  assert.equal(link.getAttribute("href"), "/go/Cadence/?gclid=FROMADS#plan");
});

test("ctrl-click and middle-click each fire once", () => {
  const page = boot();
  activate(page, anchor("/go/resident"), { ctrlKey: true });
  activate(page, anchor("/go/wellness"), { type: "auxclick", button: 1 });
  assert.equal(signupEvents(page).length, 2);
  assertSignup(signupEvents(page)[0], "resident");
  assertSignup(signupEvents(page)[1], "wellness");
});

test("right-click, a cancelled click, and a non-link do not fire", () => {
  const page = boot();
  activate(page, anchor("/go/signup"), { button: 2 });
  activate(page, anchor("/go/signup"), { defaultPrevented: true });
  activate(page, { nodeType: 1, closest: () => null });
  activate(page, anchor("/go/signup"), { type: "auxclick", button: 2 });
  assert.equal(page.pushed.length, 0);
});

test("non-signup /go/ links and a direct Optix signup URL do not fire", () => {
  const page = boot();
  for (const href of [
    "/go/vault",
    "/go/book",
    "/go/inquiry",
    "/go/grand",
    "/go/theatre",
    "/go/dominion",
    "/go/not-a-route",
    "https://den1880.optixapp.com/signup/?location=27903&plans=58571%2C58597%2C58652",
    "https://example.com/go/signup",
  ]) {
    activate(page, anchor(href));
  }
  assert.equal(page.pushed.length, 0);
});

test("an existing gtag function is used once and dataLayer is not pushed again", () => {
  const calls = [];
  function gtag() {
    calls.push(arguments);
  }
  const page = boot({ gtag });
  activate(page, anchor("/go/day-pass"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "event");
  assert.equal(calls[0][1], "signup");
  assert.equal(calls[0][2].go_slug, "day-pass");
  assert.equal(calls[0][2].send_to, "G-E89GJNWFFS");
  assert.equal(page.pushed.length, 0);
});

test("every Optix signup destination fires, and every other /go/ destination does not", () => {
  const fired = [];
  const silent = [];
  for (const [slug, dest] of Object.entries(DEST)) {
    const page = boot();
    activate(page, anchor("/go/" + slug));
    const events = signupEvents(page);
    if (isOptixSignup(dest.url)) {
      assert.equal(events.length, 1, slug);
      assertSignup(events[0], slug);
      fired.push(slug);
    } else {
      assert.equal(events.length, 0, slug);
      silent.push(slug);
    }
  }
  assert.deepEqual(fired.sort(), [
    "cadence",
    "club",
    "day-pass",
    "day-pass-4pack",
    "day-pass-monthly",
    "podcast-bundle",
    "resident",
    "signup",
    "wellness",
  ]);
  for (const slug of ["vault", "book", "inquiry", "grand", "theatre", "dominion", "cellar"]) {
    assert.ok(silent.includes(slug), slug);
  }
});

test("real page links follow the same signup map", () => {
  const htmlFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".html")) htmlFiles.push(full);
    }
  }
  walk(ROOT);

  const hrefs = new Set();
  for (const file of htmlFiles) {
    const html = fs.readFileSync(file, "utf8");
    const script = html.match(/<script src="\/assets\/js\/den-signup-event\.js"><\/script>/g) || [];
    assert.equal(script.length, 1, file);
    assert.match(
      html,
      /<script src="\/assets\/js\/den-click-id\.js"><\/script>\n<script src="\/assets\/js\/den-signup-event\.js"><\/script>/
    );
    for (const match of html.matchAll(/href="([^"]+)"/g)) hrefs.add(match[1]);
  }

  const page = boot();
  const signupHrefs = [];
  const otherGo = [];
  for (const href of hrefs) {
    if (!href.includes("/go/") && !href.includes("optixapp.com/signup")) continue;
    activate(page, anchor(href.replaceAll("&amp;", "&")));
    const events = signupEvents(page);
    const slug = events.length ? events[0][2].go_slug : "";
    if (events.length) signupHrefs.push(href + " -> " + slug);
    else if (href.includes("/go/")) otherGo.push(href);
    page.pushed.length = 0;
  }

  assert.ok(signupHrefs.some((line) => line.includes("/go/signup")));
  assert.ok(signupHrefs.some((line) => line.includes("/go/club")));
  assert.ok(signupHrefs.some((line) => line.includes("/go/day-pass")));
  assert.ok(signupHrefs.some((line) => line.includes("/go/podcast-bundle")));
  assert.ok(otherGo.some((href) => href.includes("/go/vault")));
  assert.ok(otherGo.some((href) => href.includes("/go/book")));
  assert.ok(otherGo.some((href) => href.includes("/go/inquiry")));
  assert.equal(
    signupHrefs.filter((line) => line.includes("optixapp.com")).length,
    0
  );
});

test("the script does not touch other conversion event names", () => {
  assert.equal(SOURCE.includes("optix_inquiry_submit"), false);
  assert.equal(SOURCE.includes("tour_confirmed"), false);
  assert.equal(SOURCE.includes("generate_lead"), false);
  assert.equal(SOURCE.includes(".preventDefault"), false);
  assert.equal(SOURCE.includes(".stopPropagation"), false);
});
