/* Warehouse West offline support.
   Pages: network first, so edits show up right away; the cached copy is used offline.
   Fonts, images and icons: cache first, since they rarely change.
   VERSION is a hash of the precached files, so any change to them clears old caches.
   scripts/build-site.py writes the correct value into the published copy on every build;
   `python3 scripts/check-site.py --update-sw` also refreshes this committed copy (optional). */
const VERSION = "ww-54d27577c886";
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
  // cache:"reload" skips the HTTP cache so a VERSION bump never re-saves a stale copy.
  event.waitUntil(caches.open(VERSION)
    .then(cache => cache.addAll(PRECACHE.map(path => new Request(path, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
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
    // Only the home page may refresh the offline copy; opening 404.html, an image or sw.js in a tab must not replace it.
    const scope = new URL(self.registration.scope).pathname;
    const isHome = url.pathname === scope || url.pathname === scope + "index.html";
    event.respondWith(
      fetch(request)
        .then(response => {
          if (isHome && response.ok && response.type === "basic" && !response.redirected &&
              (response.headers.get("Content-Type") || "").includes("text/html")) {
            const copy = response.clone();
            event.waitUntil(caches.open(VERSION).then(cache => cache.put("index.html", copy)));
          }
          return response;
        })
        .catch(() => caches.match("index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(hit => hit || fetch(request).then(response => {
      if (response.ok && response.type === "basic" && /\.(?:woff2|jpe?g|png|webp|svg|ico)$/.test(url.pathname)) {
        const copy = response.clone();
        event.waitUntil(caches.open(VERSION).then(cache => cache.put(request, copy)));
      }
      return response;
    }))
  );
});
