// Den 1880 — log the ad click id when a HoneyBook event inquiry reaches
// /event-inquiry-success. Included on that page only.
//
// HoneyBook is set to redirect the lead form here. This beacon posts the
// click id (address first, cookie as fallback), a timestamp, and the UTM /
// referrer values that arrived with the redirect. The Netlify function
// /inquiry-click stores the hit. The parser later joins it to the HoneyBook
// lead by time.
//
// FAIL-OPEN. Production hostnames only (den1880.co and www.den1880.co), the
// same gate as netlify/edge-functions/go.js, so a deploy preview or localhost
// never writes the store. No click id, a thrown cookie read, or a failed
// beacon: return. The thank-you page does not depend on this script.
(function () {
  try {
    var host = (location.hostname || "").toLowerCase();
    if (host !== "den1880.co" && host !== "www.den1880.co") return;

    function readCookie(name) {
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
      return "";
    }

    function usable(v) {
      if (!v || !/^[A-Za-z0-9._-]{1,200}$/.test(v)) return "";
      return v;
    }

    var params = new URLSearchParams(location.search);
    function clickId(k) {
      return usable(params.get(k)) || usable(readCookie("_den_" + k)) || "";
    }

    var payload = {
      gclid: clickId("gclid"),
      gbraid: clickId("gbraid"),
      wbraid: clickId("wbraid"),
      ts: Math.floor(Date.now() / 1000),
      referrer: document.referrer || "",
    };
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (k) {
      var v = params.get(k);
      if (v) payload[k] = v;
    });
    if (!payload.gclid && !payload.gbraid && !payload.wbraid) return;

    var body = JSON.stringify(payload);
    var sent = false;
    try {
      if (navigator.sendBeacon) {
        sent = navigator.sendBeacon(
          "/inquiry-click",
          new Blob([body], { type: "text/plain;charset=UTF-8" })
        );
      }
    } catch (e2) {}
    if (!sent && typeof fetch === "function") {
      fetch("/inquiry-click", {
        method: "POST",
        body: body,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        keepalive: true,
        credentials: "same-origin",
      }).catch(function () {});
    }
  } catch (e) {}
})();
