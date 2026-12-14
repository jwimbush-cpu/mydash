// Service worker: makes MyDash installable and usable offline with the last saved data.
const VERSION = "mydash-v40";
const SHELL = [
  "./", "index.html", "styles.css", "app.js", "calendar.js", "theme.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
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
    // On a slow or stuck connection, give up after a few seconds and use the saved copy so the app
    // still opens (it shows the newest version next time).
    const timeout = (await cache.match(cacheKey, { ignoreSearch: true })) ? 6000 : 30000;
    const res = await fetch(revalidate ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" }) : req, { signal: AbortSignal.timeout(timeout) });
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

// ---------- Notifications ----------
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    return open ? open.navigate(url).then((c) => c.focus()) : self.clients.openWindow(url);
  }));
});

// Background check (installed app on Android, roughly every few hours as the browser allows).
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "mydash-alerts") e.waitUntil(backgroundAlerts());
});
async function backgroundAlerts() {
  const prefs = await (await caches.open("mydash-prefs")).match("prefs.json").then((r) => r && r.json()).catch(() => null);
  if (!prefs?.alertsOn) return;
  const seenCache = await caches.open("mydash-prefs");
  const seen = (await seenCache.match("seen.json").then((r) => r && r.json()).catch(() => null)) || {};
  const send = async (tag, title, body, url) => {
    if (seen[tag]) return;
    seen[tag] = Date.now();
    await self.registration.showNotification(title, { body, tag, icon: "icons/icon-192.png", data: { url } });
  };
  try {
    if (!prefs.country || prefs.country === "US") {
      const r = await fetch(`https://api.weather.gov/alerts/active?point=${prefs.lat.toFixed(4)},${prefs.lon.toFixed(4)}`, { headers: { accept: "application/geo+json" } });
      for (const f of (await r.json()).features || []) await send(`wx-${f.properties.id}`, `⚠️ ${f.properties.event}`, f.properties.headline || "", "./#weather");
    }
  } catch {}
  try {
    const feed = await (await fetch(new URL("data/feed.json", self.registration.scope), { cache: "no-cache" })).json();
    for (const q of [...(feed.stocks || []).filter((q) => q.symbol === "VTI" || q.index), feed.bitcoin && { ...feed.bitcoin, label: "Bitcoin" }].filter(Boolean)) {
      if (Math.abs(q.changePct) >= (prefs.alertMove || 3)) {
        await send(`move-${q.label || q.symbol}-${(q.time || "").slice(0, 10)}-${q.changePct > 0 ? "up" : "down"}`, `${q.label || q.symbol} ${q.changePct > 0 ? "up" : "down"} ${Math.abs(q.changePct).toFixed(1)}%`, "Tap to open your markets.", "./#markets");
      }
    }
  } catch {}
  for (const [k, t] of Object.entries(seen)) if (Date.now() - t > 3 * 864e5) delete seen[k];
  await seenCache.put("seen.json", new Response(JSON.stringify(seen)));
}
