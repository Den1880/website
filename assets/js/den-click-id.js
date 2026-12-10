// Den 1880 — capture the Google click id for the /go/ booking handoff
// (netlify/edge-functions/go.js).
//
// Booking CTAs leave for Optix, a domain we can't tag, so the click id is
// stashed in a first-party cookie on landing and read back at handoff.
// 90 days (max-age=7776000) is Google's offline-conversion import limit.
//
// Included from every HTML page. A param is written only when it is present
// in the URL, so a later page view with no click id cannot wipe one that
// was captured earlier. gclid, gbraid and wbraid are stored separately as
// _den_gclid, _den_gbraid and _den_wbraid — the names go.js already reads.
(function () {
  try {
    var p = new URLSearchParams(location.search);
    ["gclid", "gbraid", "wbraid"].forEach(function (k) {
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
})();
