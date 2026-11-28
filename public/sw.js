// Minimal service worker so the app is installable. It deliberately caches
// nothing: mail content is private and always fetched fresh from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
