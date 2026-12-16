/* Warehouse West offline support.
   Pages: network first, so edits show up right away; the cached copy is used offline.
   Fonts, images and icons: cache first, since they rarely change.
   Bump VERSION whenever a precached file changes so old caches are cleared. */
const VERSION = "ww-2026-12-16";
const PRECACHE = [
  "./", "index.html", "404.html", "site.webmanifest",
  "favicon.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png",
  "img/warehouse-west-brand.webp", "img/floor.jpg", "img/bar.jpg", "img/street.jpg",
  "fonts/big-shoulders-display-latin-800-normal.woff2",
  "fonts/big-shoulders-display-latin-900-normal.woff2",
  "fonts/hanken-grotesk-latin-400-normal.woff2",
  "fonts/hanken-grotesk-latin-500-normal.woff2",
  "fonts/hanken-grotesk-latin-600-normal.woff2",
  "fonts/hanken-grotesk-latin-700-normal.woff2",
  "fonts/instrument-serif-latin-400-normal.woff2",
  "fonts/instrument-serif-latin-400-italic.woff2",
  "fonts/jetbrains-mono-latin-400-normal.woff2",
  "fonts/jetbrains-mono-latin-500-normal.woff2"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("ww-") && key !== VERSION).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch FormSubmit or map links

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then(cache => cache.put("index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(hit => hit || fetch(request).then(response => {
      if (response.ok && /\.(?:woff2|jpe?g|png|webp|svg|ico)$/.test(url.pathname)) {
        const copy = response.clone();
        caches.open(VERSION).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
