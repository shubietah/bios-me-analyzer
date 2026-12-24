/* Single source of truth for Shubietah tool version badges.
 *
 * Bump a tool's version HERE and nowhere else. Both the "Shubietah tools"
 * card on the site (index.html) and each tool page's own header badge read
 * from this object, so the numbers cannot drift apart again.
 *
 * Keys match the tool "id" in site_config.js (biosme, ecu, boardview).
 */
(function () {
  var V = {
    biosme: "2.2.0",
    ecu: "1.2.0",
    boardview: "0.6.0"
  };
  if (typeof window !== "undefined") { window.TOOL_VERSIONS = V; }
  if (typeof module !== "undefined" && module.exports) { module.exports = V; }
})();
