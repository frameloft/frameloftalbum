/* Service worker: caches the app's own files so it opens offline. It never caches
 * or sees albums or photos (those live in the browser's private storage), and it
 * only answers requests for this app's own address. */
"use strict";
const CACHE = "fl-albums-1.3.1";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "css/app.css", "icons/icon-64.png", "icons/icon-180.png", "icons/icon-512.png",
  "js/util.js", "js/exif.js", "js/zip.js", "js/model.js", "js/store.js", "js/photos.js", "js/render.js", "js/runtime.js",
  "js/editor.js", "js/sidebar.js", "js/inspector.js", "js/audiotags.js", "js/music.js", "js/export.js", "js/backup.js", "js/library.js", "js/menu.js", "js/main.js", "js/pwa.js",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
