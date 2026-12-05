/* Offline support when the app is served from a website (iPhone/iPad "Add to Home Screen").
 * Not used inside the desktop/iOS shells or when opened as a local file. */
"use strict";
(function () {
  const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (!secure || window.__TAURI__ || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () { /* offline mode is optional */ });
})();
