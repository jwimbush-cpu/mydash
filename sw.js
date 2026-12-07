// Service worker: makes MyDash installable and usable offline with the last saved data.
const VERSION = "mydash-v12";
const SHELL = [
  "./", "index.html", "styles.css", "app.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
];
// Data that should be fresh when online, but shown from the cache when offline.
const DATA_HOSTS = ["api.open-meteo.com", "api.coingecko.com", "api.weather.gov", "finnhub.io", "router.project-osrm.org"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "no-cache" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(req, cacheKey = req, revalidate = false) {
  const cache = await caches.open(VERSION);
  try {
    // For our own files, skip the browser's HTTP cache so a new version shows up on the next open.
    const res = await fetch(revalidate ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" }) : req);
    if (res.ok) cache.put(cacheKey, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(cacheKey, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith("/data/feed.json")) {
      e.respondWith(networkFirst(req, new URL("data/feed.json", self.registration.scope).href, true));
    } else {
      // App files: network first so updates show up right away, cache when offline.
      e.respondWith(networkFirst(req, req, true));
    }
  } else if (DATA_HOSTS.includes(url.hostname)) {
    e.respondWith(networkFirst(req));
  }
});
