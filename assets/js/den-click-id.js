// Den 1880 — capture the Google click id for the /go/ booking handoff
// (netlify/edge-functions/go.js) and for the HoneyBook event form.
//
// Booking CTAs leave for Optix, a domain we can't tag, so the click id is
// stashed in a first-party cookie on landing and read back at handoff.
// 90 days (max-age=7776000) is Google's offline-conversion import limit.
//
// Included from every HTML page. A param is written only when it is present
// in the URL, so a later page view with no click id cannot wipe one that
// was captured earlier. gclid, gbraid and wbraid are stored separately as
// _den_gclid, _den_gbraid and _den_wbraid — the names go.js already reads.
//
// HoneyBook's placement script copies gclid off the parent page address into
// its iframe, once, when that script loads. It does not read this cookie.
// On the ten pages that embed the form, denRestoreHoneyBookGclid() copies
// _den_gclid onto the address with history.replaceState when the address has
// no gclid yet. Each of those pages calls it at the top of the HoneyBook
// loader, before the async placement script is inserted. A MutationObserver
// in this file does the same the moment the placement div is parsed, which
// is also before that loader runs. gbraid and wbraid are not copied onto
// the address: HoneyBook's script does not forward them. The success page
// logs all three from the address, then the cookie.
(function () {
  var CLICK_KEYS = ["gclid", "gbraid", "wbraid"];

  // Trailing slash stripped so /weddings and /weddings/ are the same page.
  // These are the only pages that embed the HoneyBook lead form. The
  // observer stays off everywhere else, including the homepage.
  var FORM_PATHS = {
    "/private-events": 1,
    "/eventinquiry": 1,
    "/weddings": 1,
    "/weddings/capacity": 1,
    "/weddings/ceremony": 1,
    "/weddings/faq": 1,
    "/weddings/food-drink": 1,
    "/weddings/micro-weddings": 1,
    "/weddings/rehearsal": 1,
    "/weddings/reviews": 1,
  };

  function readCookie(name) {
    try {
      var raw = document.cookie || "";
      var parts = raw.split(";");
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        var eq = part.indexOf("=");
        if (eq === -1) continue;
        if (part.slice(0, eq).replace(/^\s+/, "") === name) {
          try {
            return decodeURIComponent(part.slice(eq + 1).trim());
          } catch (e2) {
            return "";
          }
        }
      }
    } catch (e) {}
    return "";
  }

  function onFormPage() {
    try {
      var path = location.pathname || "/";
      if (path.length > 1 && path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
      return !!FORM_PATHS[path];
    } catch (e) {
      return false;
    }
  }

  try {
    var p = new URLSearchParams(location.search);
    CLICK_KEYS.forEach(function (k) {
      var v = p.get(k);
      if (v) {
        document.cookie =
          "_den_" +
          k +
          "=" +
          encodeURIComponent(v) +
          "; path=/; max-age=7776000; SameSite=Lax" +
          (location.protocol === "https:" ? "; Secure" : "");
      }
    });
  } catch (e) {}

  // Google click ids are opaque tokens. Reject anything that could not be one
  // so a bad cookie cannot change the address bar into something else.
  function gclidFromCookie() {
    var v = readCookie("_den_gclid");
    if (!v || !/^[A-Za-z0-9._-]{1,200}$/.test(v)) return "";
    return v;
  }

  // No reload. Existing query params and the hash stay. If the address
  // already has gclid, that value wins and the cookie is left unused.
  function denRestoreHoneyBookGclid() {
    try {
      if (!document.querySelector('[class^="hb-p-"]')) return;
      var params = new URLSearchParams(location.search);
      if (params.has("gclid")) return;
      var gclid = gclidFromCookie();
      if (!gclid) return;
      params.set("gclid", gclid);
      history.replaceState(history.state, "", location.pathname + "?" + params.toString() + location.hash);
    } catch (e) {}
  }

  window.denRestoreHoneyBookGclid = denRestoreHoneyBookGclid;

  try {
    if (document.querySelector('[class^="hb-p-"]')) {
      denRestoreHoneyBookGclid();
    } else if (onFormPage() && gclidFromCookie() && !new URLSearchParams(location.search).has("gclid")) {
      var obs = new MutationObserver(function (records) {
        try {
          for (var i = 0; i < records.length; i++) {
            var nodes = records[i].addedNodes;
            for (var j = 0; j < nodes.length; j++) {
              var n = nodes[j];
              if (!n || n.nodeType !== 1) continue;
              var cls = typeof n.className === "string" ? n.className : "";
              if (cls.indexOf("hb-p-") === 0 || (n.querySelector && n.querySelector('[class^="hb-p-"]'))) {
                obs.disconnect();
                denRestoreHoneyBookGclid();
                return;
              }
            }
          }
        } catch (e2) {}
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      document.addEventListener("DOMContentLoaded", function () {
        try {
          denRestoreHoneyBookGclid();
          obs.disconnect();
        } catch (e2) {}
      });
    }
  } catch (e) {}
})();
