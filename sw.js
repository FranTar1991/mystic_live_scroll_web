// Lightweight pass-through Service Worker so Android Chrome & iOS recognize this as an installable fullscreen PWA
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Always use network so GitHub Pages updates appear immediately
});
