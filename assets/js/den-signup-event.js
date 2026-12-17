// Den 1880 — fire the GA4 `signup` key event when a /go/ link leads to Optix signup.
//
// GA4 is not on the page as gtag.js. Every page loads GTM-M4BTKWZ6 only.
// That container's Google tag is G-E89GJNWFFS. Its `signup` tag does not
// listen for a dataLayer event named signup. It listens for a link click
// whose URL contains den1880.optixapp.com/signup. Booking CTAs now point at
// /go/<slug>, and the edge redirect (netlify/edge-functions/go.js) is what
// reaches Optix, so that click trigger never sees the Optix URL.
//
// The same Google tag does consume gtag() commands. A command has to be
// pushed as an `arguments` object, which is what gtag() does. An array or a
// plain {event:'signup'} object is not a gtag command: the array is ignored
// for this purpose, and {event:'signup'} only runs GTM triggers, of which
// none send signup. send_to keeps the hit on the GA4 property. The container
// also has an Ads Google tag; without send_to the command would be offered
// to that tag too. This container's Google tag sends the hit with
// fetch keepalive (sendBeacon only when fetch is missing), so the request
// survives the click navigating to /go/.
//
// Only slugs whose destination in netlify/shared/optix-rooms.js is an Optix
// /signup URL are listed below. /go/vault, /go/book, /go/inquiry and the
// other booking slugs must not fire signup. test/den-signup-event.test.mjs
// fails if this set drifts from that map.
//
// Fires on every host, including deploy previews, so DebugView can see it.
// It does not write the click store; go.js still ignores non-production hosts.
//
// FAIL-OPEN. This listener never calls preventDefault or stopPropagation.
// A thrown error must not block the booking redirect or the click-id cookie.
(function () {
  var GA_MEASUREMENT_ID = "G-E89GJNWFFS";

  var SIGNUP_SLUGS = {
    cadence: 1,
    club: 1,
    "day-pass": 1,
    "day-pass-4pack": 1,
    "day-pass-monthly": 1,
    "podcast-bundle": 1,
    resident: 1,
    signup: 1,
    wellness: 1,
  };

  function queueGtag() {
    window.dataLayer.push(arguments);
  }

  function sendSignup(slug) {
    var params = { send_to: GA_MEASUREMENT_ID, go_slug: slug };
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag === "function") {
      window.gtag("event", "signup", params);
      return;
    }
    queueGtag("event", "signup", params);
  }

  function slugFromAnchor(anchor) {
    try {
      var href = anchor.href || anchor.getAttribute("href") || "";
      var url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return "";
      var path = url.pathname;
      if (path.length > 1 && path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
      var match = /^\/go\/([a-z0-9-]+)$/i.exec(path);
      if (!match) return "";
      var slug = match[1].toLowerCase();
      return SIGNUP_SLUGS[slug] ? slug : "";
    } catch (e) {
      return "";
    }
  }

  function anchorFromEvent(e) {
    var node = e.target;
    if (!node) return null;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || !node.closest) return null;
    return node.closest("a");
  }

  function onActivate(e) {
    try {
      if (!e || e.defaultPrevented) return;
      var button = e.button;
      if (e.type === "auxclick") {
        if (button !== 1) return;
      } else if (button != null && button !== 0) {
        return;
      }
      var anchor = anchorFromEvent(e);
      if (!anchor) return;
      var slug = slugFromAnchor(anchor);
      if (!slug) return;
      sendSignup(slug);
    } catch (err) {}
  }

  try {
    document.addEventListener("click", onActivate, true);
    document.addEventListener("auxclick", onActivate, true);
  } catch (e) {}
})();
