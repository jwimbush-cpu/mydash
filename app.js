/* MyDash: a personal daily dashboard. Plain JavaScript, no build step. */
"use strict";

// ---------- Settings ----------
const DEFAULTS = {
  place: { name: "Arlington, VA", lat: 38.8816, lon: -77.091, city: "Arlington", state: "VA", country: "US" },
  tempUnit: "fahrenheit",
  theme: "auto",     // look: "auto" (match the device), "light" or "dark"
  windUnit: "mph",
  homeMax: 450000,
  wxPlace: null,     // the place the Weather card shows, when it isn't your app location
  // Places you can switch between on the Weather card (kept on this device).
  wxPlaces: [
    { name: "Arlington, VA", lat: 38.8816, lon: -77.091, city: "Arlington", state: "VA", country: "US" },
    { name: "Tampa, FL", lat: 27.9506, lon: -82.4572, city: "Tampa", state: "FL", country: "US" },
  ],
  homeArea: "Tampa, FL", // home search area, separate from the weather location
  redfinUrl: "", // optional saved-search link pasted by the user; stays on this device
  // Commute addresses are typed on the Commute tab and kept on this device only (the code is public).
  commuteFrom: "Arlington, VA",
  commuteTo: "",
  commuteFromGeo: null, // { lat, lon, label } looked up from the address
  commuteToGeo: null,
  sportsTeams: "",   // e.g. "Commanders, Wizards"
  watchStocks: "",   // e.g. "AAPL, NVDA" (live prices from CNBC, Finnhub key optional)
  watchCrypto: "",   // e.g. "ETH, SOL"
  eiaKey: "",        // free EIA key for gas price averages
  nlrKey: "",
  newsPlaces: "",    // places for the Local news tab, separated by ";" (kept on this device)        // optional free key for EV chargers (developer.nlr.gov); a shared demo key is used without it
  alertsOn: false,   // notifications for severe weather and big market moves
  alertMove: 3,      // percent move that triggers a market alert
  googleClientId: "", // your own Google OAuth client ID (not a secret, but kept on the device)
  msClientId: "",     // your own Microsoft app registration ID
  finnhubKey: "",
};
const STORE_KEY = "mydash.settings.v1";
let settings = loadSettings();
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || "{}") }; }
  catch { return { ...DEFAULTS }; }
}
function saveSettings() { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); }

// ---------- Helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Links and media from outside data (news feeds, calendars) must be plain https URLs, never javascript: or data:.
const safeUrl = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || "")) ? String(u) : "#");
const fmtMoney = (n, d = 2) => n == null || isNaN(n) ? "–" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d });
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function ago(d) {
  const s = (Date.now() - new Date(d)) / 1000;
  if (!isFinite(s)) return "";
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
async function getJSON(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const windLabel = () => ({ mph: "mph", kmh: "km/h", kn: "kn" }[settings.windUnit]);
const tempLabel = () => (settings.tempUnit === "fahrenheit" ? "°F" : "°C");
const compass = (deg) => ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round(deg / 22.5) % 16];

const WX = {
  0: ["Clear", "☀️", "🌙"], 1: ["Mostly clear", "🌤️", "🌙"], 2: ["Partly cloudy", "⛅", "☁️"], 3: ["Overcast", "☁️", "☁️"],
  45: ["Fog", "🌫️"], 48: ["Freezing fog", "🌫️"], 51: ["Light drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Heavy drizzle", "🌧️"],
  56: ["Freezing drizzle", "🌧️"], 57: ["Freezing drizzle", "🌧️"], 61: ["Light rain", "🌦️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "🌧️"],
  66: ["Freezing rain", "🌧️"], 67: ["Freezing rain", "🌧️"], 71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "❄️"],
  77: ["Snow grains", "🌨️"], 80: ["Showers", "🌦️"], 81: ["Showers", "🌧️"], 82: ["Heavy showers", "⛈️"], 85: ["Snow showers", "🌨️"],
  86: ["Heavy snow showers", "❄️"], 95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm, hail", "⛈️"], 99: ["Severe thunderstorm", "⛈️"],
};
const wxText = (c) => (WX[c] || ["–"])[0];
const wxIcon = (c, day = 1) => { const w = WX[c] || ["", "❔"]; return (!day && w[2]) || w[1]; };

// ---------- Weather ----------
// The Weather card can show a different place (its place buttons) without changing the app's
// location from Settings, which the brief, alerts, gas stations and local news keep using.
// Only the Weather tab follows the place buttons; Home always shows your Settings location.
const wxPlace = () => (document.body.dataset.page === "weather" && settings.wxPlace && settings.wxPlace.lat != null ? settings.wxPlace : settings.place);
let wxShown = null; // the place the weather card last loaded, to reload when switching between Home and Weather
const wxIsHome = () => samePlace(wxPlace(), settings.place);
async function loadWeather() {
  wxShown = wxPlace();
  const { lat, lon, name } = wxShown;
  $("#wxPlace").textContent = `· ${name}`;
  const p = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "auto", forecast_days: 7,
    temperature_unit: settings.tempUnit, wind_speed_unit: settings.windUnit,
    precipitation_unit: settings.tempUnit === "fahrenheit" ? "inch" : "mm",
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,pressure_msl,cloud_cover",
    hourly: "temperature_2m,precipitation_probability,weather_code,is_day,wind_speed_10m,wind_gusts_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max",
  });
  const body = $("#wxBody");
  try {
    const d = await getJSON(`https://api.open-meteo.com/v1/forecast?${p}`);
    renderWeather(d);
    $("#wxUpdated").textContent = `Updated ${fmtTime(Date.now())}`;
    body.classList.remove("loading");
  } catch (e) {
    body.innerHTML = `<p class="error">Couldn't load the forecast (${esc(e.message)}). It will retry automatically.</p>`;
  }
  loadAlerts();
  loadNws();
}
let lastWeather = null, lastCommute = null, lastAlerts = [], lastBtc = null;
function renderWeather(d) {
  lastWeather = d;
  document.body.classList.toggle("night", !d.current.is_day);
  const c = d.current, h = d.hourly, dl = d.daily, W = windLabel(), T = "°";
  const nowIdx = Math.max(0, h.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hours = h.time.slice(nowIdx, nowIdx + 24).map((t, i) => {
    const k = nowIdx + i;
    const label = i === 0 ? "Now" : new Date(t).toLocaleTimeString([], { hour: "numeric" });
    return `<div class="hour"><div>${label}</div><div>${wxIcon(h.weather_code[k], h.is_day[k])}</div>
      <div class="t">${Math.round(h.temperature_2m[k])}${T}</div>
      <div class="p">${h.precipitation_probability[k] ?? 0}%</div>
      <div class="w">💨${Math.round(h.wind_speed_10m[k])}${h.wind_gusts_10m[k] > h.wind_speed_10m[k] + 5 ? "–" + Math.round(h.wind_gusts_10m[k]) : ""}</div></div>`;
  }).join("");
  const days = dl.time.map((t, i) => {
    const name = i === 0 ? "Today" : new Date(t + "T12:00").toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" });
    const day = wxPart(d, t, 6, 18), night = wxPart(d, t, 18, 30);
    return `<details class="day" data-date="${t}"${openDays.has(t) ? " open" : ""}>
      <summary><span class="dn">${name}</span>
        <span class="ic">${wxIcon(day ? day.code : dl.weather_code[i])}<small>${night ? wxIcon(night.code, 0) : ""}</small></span>
        <span class="wx-desc">${dayLine(d, t, day, night, dl.weather_code[i])}</span>
        <span class="hl"><b>${hiLo(dl, i).hi}${T}</b> <span class="rng">${hiLo(dl, i).lo}${T}</span></span>
        <span class="pp">${dl.precipitation_probability_max[i] ?? 0}%</span></summary>
      <div class="dn-panels">${["Day", "Night"].map((label, k) => dayPanel(label, k ? night : day, nwsPeriod(t, !k), T, W, k ? hiLo(dl, i).lo : hiLo(dl, i).hi)).join("")}</div>
    </details>`;
  }).join("");
  $("#wxBody").innerHTML = `
    <div class="wx-now">
      <div class="wx-icon">${wxIcon(c.weather_code, c.is_day)}</div>
      <div><div class="wx-temp">${Math.round(c.temperature_2m)}${tempLabel()}</div><div>${wxText(c.weather_code)}</div></div>
      <div class="wx-facts">
        <div><b>Feels like</b>${Math.round(c.apparent_temperature)}${T}</div>
        <div><b>Wind</b><span class="wind-arrow" style="transform:rotate(${c.wind_direction_10m + 180}deg)">↑</span> ${compass(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} ${W}</div>
        <div><b>Gusts</b>${Math.round(c.wind_gusts_10m)} ${W}</div>
        <div><b>Humidity</b>${c.relative_humidity_2m}%</div>
        <div><b>High / low</b>${hiLo(dl, 0).hi}${T} / ${hiLo(dl, 0).lo}${T}</div>
        <div><b>Rain chance</b>${dl.precipitation_probability_max[0] ?? 0}%</div>
        <div><b>UV index</b>${Math.round(dl.uv_index_max[0] ?? 0)}</div>
        <div><b>Sun</b>${fmtTime(dl.sunrise[0])} – ${fmtTime(dl.sunset[0])}</div>
      </div>
    </div>
    <div class="hourly" aria-label="Next 24 hours: temperature, rain chance, wind ${W}">${hours}</div>
    <div class="daily">${days}</div>
    <p class="fine">Tap a day for its day and night forecast. Forecast: Open-Meteo (NOAA and other national weather models)${lastNws.periods.length ? " and the National Weather Service" : ""}.</p>`;
}

// One line for the day: what the daytime looks like, plus overnight rain before 6 AM and the night if they differ.
// (The daily code alone said "Heavy rain" for a day whose rain ended before sunrise.)
function dayLine(d, t, day, night, fallback) {
  if (!day) return wxText(fallback);
  const early = wxPart(d, t, 0, 6);
  let text = wxText(day.code);
  if (early?.wetText && !day.wetText) text = `${wxText(early.code)} early, then ${text.toLowerCase()}`;
  if (night && night.code !== day.code) text += ` <span class="rng">· night: ${wxText(night.code).toLowerCase()}</span>`;
  return text;
}

// Day (6 AM-6 PM) or night (6 PM-6 AM) summary from the hourly forecast.
function wxPart(d, date, from, to) {
  const h = d.hourly, start = new Date(`${date}T00:00`).getTime();
  const idx = h.time.map((t, k) => [k, (new Date(t).getTime() - start) / 36e5]).filter(([, hr]) => hr >= from && hr < to).map(([k]) => k);
  if (idx.length < 6) return null;
  const wet = idx.filter((k) => h.weather_code[k] >= 51 && (h.precipitation_probability[k] ?? 0) >= 30);
  const codes = idx.map((k) => h.weather_code[k]);
  const code = wet.length ? Math.max(...wet.map((k) => h.weather_code[k]))
    : [...codes].sort((a, b) => codes.filter((c) => c === b).length - codes.filter((c) => c === a).length)[0];
  // When does it rain? Group wet hours into spans like "6 PM–2 AM".
  const spans = [];
  for (const k of wet) {
    const last = spans[spans.length - 1];
    if (last && k === last[1] + 1) last[1] = k; else spans.push([k, k]);
  }
  const hr = (k) => new Date(h.time[k]).toLocaleTimeString([], { hour: "numeric" });
  return {
    code,
    hi: Math.round(Math.max(...idx.map((k) => h.temperature_2m[k]))),
    lo: Math.round(Math.min(...idx.map((k) => h.temperature_2m[k]))),
    pop: Math.max(...idx.map((k) => h.precipitation_probability[k] ?? 0)),
    wind: Math.round(Math.max(...idx.map((k) => h.wind_speed_10m[k]))),
    gust: Math.round(Math.max(...idx.map((k) => h.wind_gusts_10m[k]))),
    wetText: spans.map(([a, b]) => `${wxText(h.weather_code[a]).toLowerCase()} ${hr(a)}–${new Date(new Date(h.time[b]).getTime() + 36e5).toLocaleTimeString([], { hour: "numeric" })}`).join(", "),
  };
}
function dayPanel(label, part, nws, T, W, deg) { // deg: the same high or low the day's row shows
  if (!part && !nws) return "";
  const icon = part ? wxIcon(part.code, label === "Day") : "";
  const temp = `${label === "Day" ? "High" : "Low"} ${Math.round(deg)}${T}`;
  return `<div class="dn-panel ${label.toLowerCase()}">
    <div class="dn-head">${icon} <b>${nws ? esc(nws.name) : label}</b> <span>${temp}</span></div>
    ${nws ? `<p>${esc(nws.detailedForecast)}</p>` : part ? `<p>${esc(wxText(part.code))}.${part.wetText ? ` Expect ${esc(part.wetText)}.` : ""}</p>` : ""}
    ${part ? `<div class="dn-facts"><span>💧 ${part.pop}%</span><span>💨 ${part.wind}${part.gust > part.wind + 5 ? `, gusts ${part.gust}` : ""} ${W}</span>${nws && part.wetText ? `<span>🌧️ ${esc(part.wetText)}</span>` : ""}</div>` : ""}
  </div>`;
}

// A day's high and low. Where the National Weather Service has the day ("Tuesday") and the night after it
// ("Tuesday Night"), use its numbers, so the row matches the Day and Night details. Otherwise use Open-Meteo.
function hiLo(dl, i) {
  const t = dl.time[i], day = nwsPeriod(t, true), night = nwsPeriod(t, false);
  return { hi: Math.round(day ? day.temperature : dl.temperature_2m_max[i]), lo: Math.round(night ? night.temperature : dl.temperature_2m_min[i]) };
}

// National Weather Service day and night periods ("Monday", "Monday Night") with forecaster text. U.S. only.
let lastNws = { key: "", periods: [] }, nwsPoints = {};
const openDays = new Set();
function nwsPeriod(date, daytime) {
  return lastNws.periods.find((p) => p.startTime.slice(0, 10) === date && p.isDaytime === daytime) || null;
}
async function loadNws() {
  const { lat, lon, country } = wxPlace();
  if (country && country !== "US") { lastNws = { key: "", periods: [] }; return; }
  const pt = `${lat.toFixed(4)},${lon.toFixed(4)}`, units = settings.tempUnit === "celsius" ? "si" : "us";
  try {
    nwsPoints[pt] ||= (await getJSON(`https://api.weather.gov/points/${pt}`, { headers: { accept: "application/geo+json" } })).properties.forecast;
    const f = await getJSON(`${nwsPoints[pt]}?units=${units}`, { headers: { accept: "application/geo+json" } });
    lastNws = { key: pt + units, periods: f.properties.periods || [] };
  } catch { lastNws = { key: "", periods: [] }; } // the hourly-based summary still shows
  if (lastWeather) renderWeather(lastWeather);
  if (typeof renderBrief === "function") renderBrief(); // the brief's high and low too
}
// Remember which day is open, so a refresh doesn't close it.
document.addEventListener("toggle", (e) => {
  if (!e.target.matches?.("details.day")) return;
  openDays[e.target.open ? "add" : "delete"](e.target.dataset.date);
}, true);
async function loadAlerts() {
  const box = $("#wxAlerts");
  box.innerHTML = "";
  if (wxPlace().country && wxPlace().country !== "US") return;
  try {
    const { lat, lon } = wxPlace();
    const d = await getJSON(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { accept: "application/geo+json" } });
    // Alert notifications are only for the app's own location.
    if (wxIsHome()) { lastAlerts = (d.features || []).map((f) => f.properties); checkAlerts(); }
    box.innerHTML = (d.features || []).slice(0, 4).map(({ properties: a }) =>
      `<details class="alert"><summary>⚠️ ${esc(a.event)} until ${a.ends || a.expires ? fmtTime(a.ends || a.expires) : "further notice"}</summary>
       <p>${esc(a.headline || "")}</p><p>${esc(a.instruction || "")}</p></details>`).join("");
  } catch { /* alerts are a bonus; ignore failures */ }
}

// ---------- Radar (NOAA MRMS) and wind (Windy) ----------
let map, radarLayers = [], radarFrames = [], radarIdx = 0, radarTimer = null;
function initMap() {
  const { lat, lon } = wxPlace();
  if (!map) {
    map = L.map("radarMap", { zoomControl: true, attributionControl: true }).setView([lat, lon], 7);
    // Esri's plain gray canvas (light or dark to match the device) with its city and road labels in a
    // separate layer drawn ABOVE the radar, so names stay readable through the rain colors. No key needed.
    const dark = document.documentElement.dataset.theme === "light" ? "Light" : "Dark";
    const esri = (name) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${dark}_Gray_${name}/MapServer/tile/{z}/{y}/{x}`;
    const attribution = 'Map &copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors';
    L.tileLayer(esri("Base"), { maxZoom: 12, attribution }).addTo(map);
    map.createPane("labels");
    Object.assign(map.getPane("labels").style, { zIndex: 650, pointerEvents: "none" });
    L.tileLayer(esri("Reference"), { maxZoom: 12, pane: "labels", className: "map-labels" }).addTo(map);
    L.circleMarker([lat, lon], { radius: 7, color: "#fff", weight: 2.5, fillColor: "#0ea5e9", fillOpacity: 1, pane: "labels" }).addTo(map); // your spot, above the radar
    // Zooming in past the national map's detail (or panning to another radar's area) switches radar source.
    let t = null;
    map.on("moveend", () => { clearTimeout(t); t = setTimeout(async () => { if ((await radarSource()).key !== radarKey) loadRadar(); }, 500); });
  } else {
    map.setView([lat, lon], map.getZoom());
    map.eachLayer((l) => l instanceof L.CircleMarker && l.setLatLng([lat, lon]));
  }
}
// Radar: NOAA's quality-controlled NEXRAD base reflectivity mosaic (MRMS), served by
// NOAA's opengeo WMS. Free, no key, U.S. only. It keeps about 2 hours of scans,
// one every ~2 minutes; we show one frame every 5 minutes over the last hour.
// Frames are preloaded, a frame is only shown once its tiles have loaded, and
// layers are only rebuilt when a new scan is published, so the map never blanks out.
const NOAA_WMS = "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows";
const RADAR_MINUTES = 60, RADAR_STEP_MIN = 5;
const RADAR_OPACITY = 0.75;
// Zoomed in, the national mosaic's 1 km squares look blocky. From this zoom on, the map uses the
// nearest radar's own "super-resolution" scan instead (250 m steps, about 4x finer), from the same
// NOAA server. The nearest radar comes from the Weather Service's point lookup for the map center.
const RADAR_CLOSE_ZOOM = 8;
const radarSiteCache = new Map();
let radarLatest = 0, radarKey = "";
async function radarSiteAt(lat, lon) {
  const k = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  if (!radarSiteCache.has(k)) {
    radarSiteCache.set(k, getJSON(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { accept: "application/geo+json" } })
      .then((d) => /^K[A-Z]{3}$/.test(d.properties?.radarStation || "") ? d.properties.radarStation.toLowerCase() : "")
      .catch(() => ""));
  }
  return radarSiteCache.get(k);
}
const RADAR_NATIONAL = { key: "conus", url: NOAA_WMS, layer: "conus_bref_qcd", label: "", tolerance: 3,
  attribution: '<a href="https://www.nssl.noaa.gov/projects/mrms/">NOAA MRMS</a> radar' };
async function radarSource() {
  const national = RADAR_NATIONAL;
  if (!map || map.getZoom() < RADAR_CLOSE_ZOOM) return national;
  const c = map.getCenter();
  const site = await radarSiteAt(c.lat, c.lng);
  if (!site) return national;
  return { key: site, url: `https://opengeo.ncep.noaa.gov/geoserver/${site}/ows`, layer: `${site}_sr_bref`, label: site.toUpperCase(), tolerance: 6,
    attribution: `NOAA NEXRAD ${site.toUpperCase()} radar` };
}
function waitForTiles(layer, ms = 10000) {
  return new Promise((resolve) => {
    if (layer._map && !layer.isLoading()) return resolve();
    const done = () => { clearTimeout(t); layer.off("load", done); resolve(); };
    const t = setTimeout(done, ms);
    layer.on("load", done);
  });
}
async function radarTimes(src = RADAR_NATIONAL) {
  const res = await fetch(`${src.url}?service=wms&version=1.3.0&request=GetCapabilities`, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let xml = await res.text();
  // A radar's server lists several products; use the time list of the one shown.
  const at = xml.indexOf(`<Name>${src.layer}</Name>`);
  if (at > 0) xml = xml.slice(at);
  const m = xml.match(/<Dimension[^>]*name="time"[^>]*>([^<]+)</);
  if (!m) throw new Error("no time list");
  const all = m[1].split(",").map((t) => t.trim()).filter(Boolean).sort();
  // Pick the scan closest to each 5-minute step back from the newest one.
  const newest = Date.parse(all[all.length - 1]);
  const picks = [];
  for (let back = RADAR_MINUTES; back >= 0; back -= RADAR_STEP_MIN) {
    const target = newest - back * 60000;
    let best = null;
    for (const t of all) if (!best || Math.abs(Date.parse(t) - target) < Math.abs(Date.parse(best) - target)) best = t;
    if (best && Math.abs(Date.parse(best) - target) < src.tolerance * 60000 && !picks.includes(best)) picks.push(best);
  }
  return picks;
}
let radarRun = 0;
async function loadRadar() {
  const run = ++radarRun;
  $("#radarNote").textContent = wxPlace().country && wxPlace().country !== "US"
    ? "Radar covers the U.S. only. Use the Wind tab for other places." : "";
  let src = await radarSource();
  let times;
  try { times = await radarTimes(src); }
  catch (e) {
    if (src.key !== "conus") { // the close-up radar didn't answer: use the national map
      src = RADAR_NATIONAL;
      try { times = await radarTimes(src); } catch { times = null; }
    }
    if (!times) {
      if (radarLayers.length) return; // keep what's on screen
      times = [null]; // fall back to the newest scan only
    }
  }
  const latest = times[times.length - 1] ? Date.parse(times[times.length - 1]) : Date.now();
  if (latest === radarLatest && src.key === radarKey && radarLayers.length) return; // nothing new yet
  const frames = times.map((t) => ({ time: t ? Date.parse(t) : Date.now(), iso: t, label: src.label }));
  const layers = frames.map((f) => L.tileLayer.wms(src.url, {
    layers: src.layer, format: "image/png", transparent: true, version: "1.1.1",
    ...(f.iso ? { time: f.iso } : {}),
    opacity: 0, maxZoom: 12, zIndex: 10, className: "radar-frame",
    detectRetina: true, // ask NOAA for 2x-size images on high-resolution screens (phones, laptops)
    updateWhenZooming: false, keepBuffer: 4,
    attribution: src.attribution,
  }).addTo(map));
  // Keep the old frames on screen until the newest new frame has loaded, then swap.
  await waitForTiles(layers[layers.length - 1]);
  if (run !== radarRun) { layers.forEach((l) => map.removeLayer(l)); return; } // a newer request took over
  const old = radarLayers;
  radarLayers = layers; radarFrames = frames; radarLatest = latest; radarKey = src.key;
  $("#radarSlider").max = frames.length - 1;
  showFrame(radarTimer ? Math.min(radarIdx, frames.length - 1) : frames.length - 1);
  setTimeout(() => old.forEach((l) => map.removeLayer(l)), 400);
}
function showFrame(i) {
  if (!radarLayers.length) return;
  radarIdx = (i + radarLayers.length) % radarLayers.length;
  radarLayers.forEach((l, k) => l.setOpacity(k === radarIdx ? RADAR_OPACITY : 0));
  $("#radarSlider").value = radarIdx;
  const latest = radarIdx === radarLayers.length - 1;
  const f = radarFrames[radarIdx];
  $("#radarTime").textContent = `${fmtTime(f.time)}${latest ? " (latest)" : ""}${f.label ? ` · ${f.label} close-up` : ""}`;
}
function toggleRadarPlay() {
  if (radarTimer) {
    clearTimeout(radarTimer); radarTimer = null;
    $("#radarPlay").textContent = "Play";
    showFrame(radarLayers.length - 1); // stop on the latest scan
    return;
  }
  $("#radarPlay").textContent = "Pause";
  const step = async () => {
    const next = (radarIdx + 1) % radarLayers.length;
    await waitForTiles(radarLayers[next], 4000); // don't show a half-loaded frame
    if (!radarTimer) return;
    showFrame(next);
    // Linger on the latest scan so it's easy to read.
    radarTimer = setTimeout(step, next === radarLayers.length - 1 ? 1800 : 550);
  };
  radarTimer = setTimeout(step, 0);
}
function windEmbedUrl() {
  const { lat, lon } = wxPlace();
  const p = new URLSearchParams({
    type: "map", location: "coordinates", lat, lon, detailLat: lat, detailLon: lon, zoom: 7,
    overlay: "wind", product: "ecmwf", level: "surface", marker: "true", message: "true",
    metricWind: { mph: "mph", kmh: "km/h", kn: "kt" }[settings.windUnit],
    metricTemp: settings.tempUnit === "fahrenheit" ? "°F" : "°C",
  });
  return `https://embed.windy.com/embed.html?${p}`;
}
function switchMap(kind) {
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.map === kind));
  const wind = $("#windMap");
  $("#radarMap").hidden = kind !== "radar";
  $("#radarControls").hidden = kind !== "radar";
  wind.hidden = kind !== "wind";
  if (kind === "wind" && wind.dataset.src !== windEmbedUrl()) wind.src = wind.dataset.src = windEmbedUrl();
  if (kind === "radar") map.invalidateSize();
}

// ---------- Shared data feed (built by the GitHub Action) ----------
let feed = null;
let feedReady = null;
function loadFeed() { return (feedReady = loadFeedNow()); }
async function loadFeedNow() {
  try {
    feed = await getJSON(`data/feed.json?t=${Date.now()}`, { cache: "no-store" });
  } catch {
    feed = feed || null;
  }
  applyLive(); // scores read straight from ESPN are newer than the scheduled feed
  $("#feedStamp").textContent = feed ? `News updated ${ago(feed.generatedAt)}` : "News feed not built yet. It appears after the first scheduled update.";
  renderNews();
  renderLocalNews(); // on Home too, as a short list
  await renderStocks();
}
// News: a compact list on Home; on its own tab, a lead story and picture cards with a source filter.
const hue = (t) => Math.round(([...String(t)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) * 137.508) % 360);
const initials = (t) => String(t).split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
// "Tampa, FL" -> ["tampa", "florida"]: words that mark a story as local to the home search area.
function areaWords(area) {
  const { city, state } = parseArea(area || "");
  return [city, Object.keys(STATES).find((n) => STATES[n] === state) || "", city === "Tampa" ? "Tampa Bay" : ""].filter(Boolean).map((x) => x.toLowerCase());
}
function newsSummary(i) {
  let t = String(i.summary || "").replace(/\s+/g, " ").trim();
  if (t.toLowerCase().startsWith(i.title.toLowerCase())) t = t.slice(i.title.length).trim();
  t = t.replace(/(?<=[.!?…])\s*The post .*$/, "").replace(/\s*(continue reading|read more)\W*$/i, "").trim();
  return t.length > 220 ? t.slice(0, 217).replace(/\s+\S*$/, "") + "…" : t;
}
function newsItem(i, key, n) {
  const pic = i.image || i.art;
  const sum = newsSummary(i);
  return `<li class="story${n === 0 ? " lead" : ""}" data-src="${esc(i.source)}">
    <div class="pic" style="--h:${hue(i.source)}">${pic ? `<img src="${esc(safeUrl(pic))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : ""}<span>${esc(initials(i.source))}</span></div>
    <div class="txt">
      <div class="meta"><span class="src" style="--h:${hue(i.source)}">${esc(i.source)}</span>${i.mine ? `<span class="mine">${esc(i.mine)}</span>` : ""}${i.date ? `<span>${ago(i.date)}</span>` : ""}</div>
      <a class="ttl" href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener">${esc(i.title)}</a>
      ${sum ? `<p class="sum">${esc(sum)}</p>` : ""}
      ${key === "music" ? musicLinks(i) : ""}
    </div></li>`;
}
function renderNews() {
  document.querySelectorAll(".news:not(#news-local)").forEach((el) => {
    const key = el.dataset.section, sec = feed?.sections?.[key];
    el.replaceChildren($("#newsTpl").content.cloneNode(true));
    $("h2", el).textContent = sec?.title || { nfl: "NFL news", realestate: "Real estate news", markets: "Market news", tech: "Tech news", world: "World news", us: "U.S. news", music: "New R&B and Hip-Hop" }[key];
    const ol = $("ol", el);
    if (!sec?.items?.length) { ol.innerHTML = `<li class="muted">No headlines yet.</li>`; return; }
    let items = sec.items;
    // Stories about your teams (NFL) or your home search area (real estate) come first.
    const picks = key === "nfl" ? list(settings.sportsTeams).map((x) => x.toLowerCase()).filter((x) => x.length > 3)
      : key === "realestate" ? areaWords(settings.homeArea) : [];
    if (picks.length) {
      const mine = (i) => (key === "realestate" && i.local) || picks.some((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(`${i.title} ${i.summary || ""}`));
      items = [...items.filter(mine).map((i) => ({ ...i, mine: key === "nfl" ? "★ Your team" : `★ ${i.local || parseArea(settings.homeArea).city || "Your area"}` })), ...items.filter((i) => !mine(i))];
    }
    ol.innerHTML = items.map((i, n) => newsItem(i, key, n)).join("");
    const sources = [...new Set(sec.items.map((i) => i.source))];
    $(".src-filter", el).innerHTML = [`<button class="chip on" data-filter="">All</button>`, ...sources.map((s) => `<button class="chip" data-filter="${esc(s)}">${esc(s)}</button>`)].join("");
    $(".stamp", el).textContent = `${sources.length} sources`;
  });
}
// ---------- Local news: places saved on this device; the browser asks GDELT directly ----------
// GDELT (a free index of news sites worldwide) allows one request every 5 seconds, so places load
// one after another, and results are kept on this device for 30 minutes.
const LOCAL_CACHE = "mydash.localnews.v1";
let localPick = "";
function newsPlaces() {
  const raw = (settings.newsPlaces || "").split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
  const out = raw.length ? raw : [settings.place.name, settings.homeArea].filter(Boolean);
  return [...new Set(out)].slice(0, MAX_NEWS_PLACES);
}
const MAX_NEWS_PLACES = 8;
function localQuery(place) {
  const { city, state } = parseArea(place);
  const name = city || place.split(",")[0].trim();
  const stateName = state && Object.keys(STATES).find((n) => STATES[n] === state);
  return { name, q: `"${name}"${stateName ? ` "${stateName}"` : ""} sourcecountry:US sourcelang:english` };
}
const gdeltDate = (d) => d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z` : "";
let gdeltLast = 0;
async function gdeltQuery(q) {
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=artlist&format=json&maxrecords=75&sort=datedesc&timespan=3d`;
  let res;
  for (let tries = 0; tries < 3; tries++) {
    const wait = gdeltLast + 5500 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    gdeltLast = Date.now();
    res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 6000));
  }
  if (!res.ok) throw new Error(res.status === 429 ? "the news index is busy" : `HTTP ${res.status}`);
  const text = await res.text();
  // When it is busy GDELT sometimes answers with an empty body or "{}" instead of an error.
  if (!text.trim()) return [];
  try { return JSON.parse(text).articles || []; } catch { throw new Error("the news index didn't understand the place name"); }
}
// GDELT is free but patchy: some hours it returns nothing for a place that had dozens of stories an
// hour before. So an empty answer is never kept, a narrower search is followed by a broader one, and
// the last good list (up to a day old) is shown when a new search comes back empty or fails.
async function gdeltFetch(place, { fresh = false } = {}) {
  const cache = JSON.parse(localStorage.getItem(LOCAL_CACHE) || "{}");
  const hit = cache[place];
  if (!fresh && hit?.items?.length && Date.now() - hit.at < 30 * 60e3) return { items: hit.items };
  const { name, q } = localQuery(place);
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  const tidy = (arts) => {
    const seen = new Set();
    return arts.filter((a) => /^https:/.test(a.url || "")).map((a) => ({
      title: String(a.title || "").replace(/\s+([,.:;!?])/g, "$1").replace(/\s+/g, " ").trim(),
      link: a.url, image: /^https:/.test(a.socialimage || "") ? a.socialimage : "", source: (a.domain || "").replace(/^www\./, ""),
      date: gdeltDate(a.seendate),
    })).filter((i) => {
      const k = i.title.toLowerCase().slice(0, 60);
      if (!i.title || seen.has(k)) return false;
      seen.add(k); return true;
    }).map((i) => ({ ...i, inTitle: re.test(i.title) }));
  };
  let items = [], err = null;
  try {
    items = tidy(await gdeltQuery(q));
    // Nothing with the state named too: try the place name alone, and keep only headlines that name it.
    if (!items.length) items = tidy(await gdeltQuery(`"${name}" sourcecountry:US`)).filter((i) => i.inTitle);
  } catch (e) { err = e; }
  if (!items.length) {
    if (hit?.items?.length && Date.now() - hit.at < 24 * 3600e3) return { items: hit.items, from: hit.at };
    if (err) throw err;
    return { items: [] };
  }
  // Stories with the place in the headline first, then ones that mention it.
  const sorted = [...items.filter((i) => i.inTitle), ...items.filter((i) => !i.inTitle)].slice(0, 30);
  cache[place] = { at: Date.now(), items: sorted };
  for (const k of Object.keys(cache)) if (!newsPlaces().includes(k)) delete cache[k];
  try { localStorage.setItem(LOCAL_CACHE, JSON.stringify(cache)); } catch {}
  return { items: sorted };
}
// Where a place is: from Settings or the saved weather places, else looked up once and kept.
const NEWS_GEO = "mydash.newsgeo.v1";
async function placeCoords(place) {
  const known = [settings.place, settings.wxPlace, ...(settings.wxPlaces || [])].find((p) => p && p.lat != null && String(p.name).toLowerCase() === place.toLowerCase());
  if (known) return [known.lat, known.lon];
  const cache = JSON.parse(localStorage.getItem(NEWS_GEO) || "{}");
  if (cache[place]) return cache[place];
  const { city, state } = parseArea(place);
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city || place.split(",")[0].trim())}&count=10&language=en&format=json`);
  const r = (d.results || []).find((x) => !state || (x.country_code === "US" && STATES[x.admin1] === state));
  if (!r) return null;
  cache[place] = [r.latitude, r.longitude];
  try { localStorage.setItem(NEWS_GEO, JSON.stringify(cache)); } catch {}
  return cache[place];
}
// The closest place the server builds news for, if it is within 60 miles of this one.
async function nearbyBuilt(place) {
  const geo = feed?.localGeo || {};
  const at = await placeCoords(place).catch(() => null);
  if (!at) return null;
  return Object.entries(geo).filter(([k]) => feed.local?.[k]?.length)
    .map(([key, ll]) => ({ key, miles: Math.round(milesBetween({ lat: at[0], lon: at[1] }, { lat: ll[0], lon: ll[1] })) }))
    .filter((x) => x.miles <= 60).sort((x, y) => x.miles - y.miles)[0] || null;
}
let localRun = 0;
let localRetry = ""; // a place whose next search skips the 30-minute cache
async function renderLocalNews() {
  const el = $("#news-local");
  if (!el) return;
  const run = ++localRun;
  const places = newsPlaces();
  if (localPick && !places.includes(localPick)) localPick = "";
  const pick = localPick || places[0];
  el.replaceChildren($("#newsTpl").content.cloneNode(true));
  $("h2", el).textContent = "Local news";
  $(".src-filter", el).setAttribute("aria-label", "Choose a place");
  $(".src-filter", el).innerHTML = places.map((p) => `<button class="chip${p === pick ? " on" : ""}" data-place="${esc(p)}">📍 ${esc(p)}</button>`).join("")
    + (places.length < MAX_NEWS_PLACES ? `<button class="chip" type="button" data-local-add>＋ Add place</button>` : "")
    + (places.length > 1 ? `<button class="chip" type="button" data-local-remove="${esc(pick)}" title="Remove ${esc(pick)} from your places">✕ Remove ${esc(pick)}</button>` : "")
    + `<div class="wx-add local-add" hidden><input type="search" placeholder="Search a city, e.g. Raleigh, NC" autocomplete="off" aria-label="Search a city to add"><ul class="results"></ul></div>`;
  const ol = $("ol", el);
  ol.innerHTML = `<li class="muted">Finding news for ${esc(pick)}…</li>`;
  try {
    if (!feed) await feedReady?.catch(() => {});
    if (run !== localRun) return;
    // "Arlington, Virginia" and "arlington, va" both match the built "Arlington, VA".
    const norm = (x) => { const a = parseArea(x); return a.city ? `${a.city},${a.state}`.toLowerCase() : x.toLowerCase().replace(/\s+/g, ""); };
    const builtKey = Object.keys(feed?.local || {}).find((k) => norm(k) === norm(pick));
    const built = builtKey && feed.local[builtKey];
    let items = built?.length ? built.map((i) => ({ ...i, inTitle: true })) : null, note = "", err = null;
    if (!items) {
      let got = { items: [] };
      try { got = await gdeltFetch(pick, { fresh: localRetry === pick }); } catch (e) { err = e; }
      localRetry = "";
      if (run !== localRun) return;
      items = got.items;
      if (got.from) note = `The news index didn't answer just now, so these are from ${ago(new Date(got.from).toISOString())}.`;
      if (!items.length) {
        const near = await nearbyBuilt(pick);
        if (run !== localRun) return;
        if (near) {
          items = feed.local[near.key].map((i) => ({ ...i, inTitle: true }));
          note = `No recent stories turned up for ${pick}${err ? ` (${err.message})` : ""}, so here is news from ${near.key}, ${near.miles} miles away.`;
        } else if (err) throw err;
      }
    }
    const { name } = localQuery(pick);
    const retry = `<button class="chip" type="button" data-local-retry="${esc(pick)}">↻ Try again</button>`;
    ol.innerHTML = (note ? `<li class="muted local-note">${esc(note)} ${built ? "" : retry}</li>` : "") + (items.length
      ? items.map((i, n) => newsItem({ ...i, mine: i.inTitle ? "" : `Mentions ${name}` }, "local", n)).join("")
      : `<li class="muted">No stories about ${esc(pick)} turned up. The free news index used for places you add is patchy some hours, so it may find some in a few minutes. ${retry}</li>`);
    ol.insertAdjacentHTML("beforeend", `<li class="more-local"><a class="chip" href="https://news.google.com/search?q=${encodeURIComponent(pick)}&hl=en-US&gl=US&ceid=US:en" target="_blank" rel="noopener">More ${esc(name)} news on Google News ↗</a></li>`);
    const n = new Set(items.map((i) => i.source)).size;
    $(".stamp", el).textContent = `${n} source${n === 1 ? "" : "s"} · last 3 days`;
  } catch (e) {
    if (run !== localRun) return;
    ol.innerHTML = `<li class="error">Couldn't load news for ${esc(pick)} (${esc(e.message)}). Try again in a minute, or <a href="https://news.google.com/search?q=${encodeURIComponent(pick)}&hl=en-US&gl=US&ceid=US:en" target="_blank" rel="noopener">open ${esc(pick)} on Google News</a>.</li>`;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("#news-local [data-place]");
  if (b) { localPick = b.dataset.place; renderLocalNews(); return; }
  const again = e.target.closest("#news-local [data-local-retry]");
  if (again) { localRetry = again.dataset.localRetry; renderLocalNews(); return; }
  if (e.target.closest("#news-local [data-local-add]")) {
    const add = $("#news-local .local-add");
    add.hidden = !add.hidden;
    if (!add.hidden) $("input", add).focus();
    return;
  }
  const rm = e.target.closest("#news-local [data-local-remove]");
  if (rm) { setNewsPlaces(newsPlaces().filter((p) => p !== rm.dataset.localRemove)); localPick = ""; renderLocalNews(); return; }
  const res = e.target.closest("#news-local .results [data-geo]");
  if (res) {
    const geo = JSON.parse(res.dataset.geo), name = geo.name;
    try { const c = JSON.parse(localStorage.getItem(NEWS_GEO) || "{}"); c[name] = [geo.lat, geo.lon]; localStorage.setItem(NEWS_GEO, JSON.stringify(c)); } catch {}
    const now = newsPlaces();
    if (!now.some((p) => p.toLowerCase() === name.toLowerCase())) setNewsPlaces([...now, name].slice(0, MAX_NEWS_PLACES));
    localPick = now.find((p) => p.toLowerCase() === name.toLowerCase()) || name;
    renderLocalNews();
  }
});
// The Local tab's places are kept as one ";"-separated list on this device. Saving the whole list
// (the defaults included) means adding a place never drops the ones already shown.
function setNewsPlaces(places) {
  settings.newsPlaces = places.join("; ");
  saveSettings();
}

// Source filter chips on a news page.
document.addEventListener("click", (e) => {
  const b = e.target.closest(".src-filter [data-filter]");
  if (!b) return;
  const sec = b.closest(".news"), want = b.dataset.filter;
  sec.querySelectorAll(".src-filter .chip").forEach((c) => c.classList.toggle("on", c === b));
  let first = true;
  sec.querySelectorAll("li.story").forEach((li) => {
    const show = !want || li.dataset.src === want;
    li.hidden = !show;
    li.classList.toggle("lead", show && first);
    if (show) first = false;
  });
});

// Music: a 30-second preview (Apple) when the release was found, plus Spotify and Apple Music links.
function musicLinks(i) {
  const q = encodeURIComponent(i.artist && i.track ? `${i.artist} ${i.track}` : i.title.replace(/["“”]/g, ""));
  return `<div class="music-links">
    ${i.preview ? `<button class="btn small play" data-src="${esc(safeUrl(i.preview))}" aria-label="Play preview of ${esc(i.track)}">▶ Preview</button>` : ""}
    <a class="chip" href="https://open.spotify.com/search/${q}" target="_blank" rel="noopener">Spotify</a>
    <a class="chip" href="${esc(i.apple ? safeUrl(i.apple) : `https://music.apple.com/us/search?term=${q}`)}" target="_blank" rel="noopener">Apple Music</a>
  </div>`;
}
let previewAudio = null;
document.addEventListener("click", (e) => {
  const b = e.target.closest("button.play");
  if (!b) return;
  if (previewAudio && previewAudio.dataset.src === b.dataset.src && !previewAudio.paused) { previewAudio.pause(); b.textContent = "▶ Preview"; return; }
  previewAudio?.pause();
  document.querySelectorAll("button.play").forEach((x) => (x.textContent = "▶ Preview"));
  previewAudio = new Audio(b.dataset.src); previewAudio.dataset.src = b.dataset.src;
  previewAudio.onended = () => (b.textContent = "▶ Preview");
  previewAudio.play().then(() => (b.textContent = "⏸ Pause")).catch(() => (b.textContent = "Preview unavailable"));
});

// ---------- Markets ----------
function sparkline(values, up) {
  if (!values || values.length < 2) return "";
  const min = Math.min(...values), max = Math.max(...values), w = 200, h = 28;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / (max - min || 1)) * (h - 4) - 2}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" points="${pts}" class="${up ? "up" : "down"}" style="stroke:var(--${up ? "up" : "down"})"/></svg>`;
}
// Each quote card can be tapped open for details. The quote's data is kept here by a short key.
const quoteByKey = new Map();
let quoteSeq = 0;
const asOf = (t) => {
  if (!t) return "";
  const d = new Date(t), today = new Date().toDateString() === d.toDateString();
  return "as of " + d.toLocaleString([], today ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
};
function quoteHtml(q, big = false) {
  const up = q.change >= 0, cls = up ? "up" : "down", sign = up ? "+" : "";
  const key = "q" + ++quoteSeq;
  quoteByKey.set(key, q);
  const when = asOf(q.time);
  return `<div class="quote${big ? " big" : ""}" tabindex="0" role="button" aria-expanded="false" data-q="${key}">
    <div class="sym">${esc(q.label || q.symbol)}</div>
    <div class="px">${fmtPx(q, q.price)}</div>
    <div class="name">${esc(q.name || "")}${when ? ` · <span class="asof">${esc(when)}</span>` : ""}</div>
    <div class="chg ${cls}">${sign}${q.change.toFixed(2)} (${sign}${q.changePct.toFixed(2)}%)${q.changeFromOpen ? " since open" : ""}</div>
    ${sparkline(q.spark, up)}</div>`;
}
const fmtPx = (q, v) => v == null || isNaN(v) ? "–" : q.index ? v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : fmtMoney(v, v > 1000 ? 0 : 2);
function bigChart(values, up) {
  if (!values || values.length < 2) return "";
  const min = Math.min(...values), max = Math.max(...values), w = 300, h = 90;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - ((v - min) / (max - min || 1)) * (h - 8) - 4).toFixed(1)}`).join(" ");
  return `<svg class="bigchart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="Price over the last month"><polyline fill="none" stroke-width="2" points="${pts}" style="stroke:var(--${up ? "up" : "down"})"/></svg>`;
}
function quoteDetail(q) {
  const rows = [];
  const add = (k, v) => v && rows.push(`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`);
  const range = (lo, hi) => lo != null && hi != null ? `${fmtPx(q, lo)} – ${fmtPx(q, hi)}` : "";
  add("Previous close", q.prevClose != null ? fmtPx(q, q.prevClose) : "");
  add("Day range", range(q.dayLow, q.dayHigh));
  add("52-week range", range(q.yearLow, q.yearHigh));
  add("Volume", q.volume ? q.volume.toLocaleString("en-US") : "");
  add("Exchange", q.exchange || "");
  add("Price time", q.time ? new Date(q.time).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "");
  add("Source", q.source || "");
  const sym = q.yahoo || (q.symbol === "BTC" ? "BTC-USD" : q.symbol);
  const vals = q.spark && q.spark.length > 1 ? q.spark : null;
  return `<div class="qdetail">
    ${vals ? `${bigChart(vals, vals[vals.length - 1] >= vals[0])}<p class="fine">Last month of daily closes: low ${fmtPx(q, Math.min(...vals))}, high ${fmtPx(q, Math.max(...vals))}.</p>` : ""}
    ${rows.length ? `<dl class="facts">${rows.join("")}</dl>` : ""}
    <div class="music-links">
      <a class="chip" href="https://finance.yahoo.com/quote/${encodeURIComponent(sym)}" target="_blank" rel="noopener">Yahoo Finance</a>
      ${q.index ? "" : `<a class="chip" href="https://www.google.com/finance/quote/${encodeURIComponent(q.symbol)}" target="_blank" rel="noopener">Google Finance</a>`}
    </div></div>`;
}
function toggleQuote(el) {
  const open = !el.classList.contains("open");
  el.classList.toggle("open", open);
  el.setAttribute("aria-expanded", String(open));
  el.querySelector(".qdetail")?.remove();
  if (open) el.insertAdjacentHTML("beforeend", quoteDetail(quoteByKey.get(el.dataset.q) || {}));
}
document.addEventListener("click", (e) => {
  const el = e.target.closest(".quote[data-q]");
  if (el && !e.target.closest(".qdetail a")) toggleQuote(el);
});
document.addEventListener("keydown", (e) => {
  const el = e.target.closest?.(".quote[data-q]");
  if (el && e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggleQuote(el); }
});
// U.S. stock market hours, 9:30 to 4:00 Eastern on weekdays (holidays not counted).
function marketOpen(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  const mins = Number(p.hour) * 60 + Number(p.minute);
  return !["Sat", "Sun"].includes(p.weekday) && mins >= 570 && mins < 960;
}
// Live prices come straight from CNBC's public quote feed: no key, about real time, and it allows
// browser requests (CORS *). The scheduled feed only runs a few times a day, so it's the fallback.
const CNBC_SYM = { "^GSPC": ".SPX", "^DJI": ".DJI", "^IXIC": ".IXIC", "^RUT": ".RUT", "ES=F": "@SP.1", "YM=F": "@DJ.1", "NQ=F": "@ND.1" };
const cnbcSym = (s) => CNBC_SYM[s] || s.replace("-", "."); // BRK-B -> BRK.B
const cnbcNum = (v) => { const n = parseFloat(String(v ?? "").replace(/[,%+$]/g, "")); return isNaN(n) ? undefined : n; };
async function cnbcQuotes(symbols) {
  const want = symbols.map(cnbcSym);
  const d = await getJSON(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(want.join("|"))}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`, { timeout: 10000 });
  const out = new Map();
  for (const r of [].concat(d?.FormattedQuoteResult?.FormattedQuote || [])) {
    const i = want.indexOf(r.symbol), price = cnbcNum(r.last);
    if (i < 0 || Number(r.code) !== 0 || price == null) continue; // code 1 = unknown symbol
    // "2026-12-11T13:17:18.847-0500": add the colon to the offset so every browser parses it.
    const t = new Date(String(r.last_time || "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
    out.set(symbols[i], {
      price, change: cnbcNum(r.change) ?? 0, changePct: cnbcNum(r.change_pct) ?? 0, changeFromOpen: false,
      dayHigh: cnbcNum(r.high), dayLow: cnbcNum(r.low), prevClose: cnbcNum(r.previous_day_closing),
      volume: cnbcNum(r.volume), time: isNaN(t) ? new Date().toISOString() : t.toISOString(),
      fullName: r.name || r.shortName || "", source: "CNBC (live)",
    });
  }
  return out;
}
function drawStocks(live) {
  const list = $("#stockList");
  const quotes = feed?.stocks || [];
  list.classList.remove("loading");
  renderTiles();
  list.innerHTML = quotes.length ? quotes.map((q) => quoteHtml(q)).join("") : `<p class="muted">Stock prices appear after the first scheduled update.</p>`;
  const open = marketOpen();
  const t = quotes.filter((q) => q.time).map((q) => q.time).sort().pop();
  $("#mktStatus").innerHTML = quotes.length
    ? `<span class="dot ${open ? "on" : ""}"></span>${open ? "Market open" : "Market closed"}${t ? ` · prices ${esc(asOf(t))}` : ""}`
    : "";
  // When the stock market is closed, futures show where it's heading.
  const fut = feed?.futures || [];
  $("#futuresWrap").hidden = open || !fut.length;
  $("#futuresList").innerHTML = fut.map((q) => quoteHtml(q)).join("");
  $("#mktNote").textContent = quotes.length
    ? `${live ? `Live prices from ${live}, updated every minute while the market is open.` : "Live prices are unavailable right now, so these are from the last scheduled update (Yahoo Finance)."} Futures trade nearly around the clock, Sunday evening to Friday evening. Tap any price for details. Sparkline: last month.`
    : "";
}
async function renderStocks() {
  drawStocks(""); // the saved prices right away, then live ones
  const quotes = [...(feed?.stocks || []), ...(feed?.futures || [])];
  if (!quotes.length) return;
  let live = "";
  const newer = (l, q) => l && (!q.time || new Date(l.time) >= new Date(q.time));
  try {
    const got = await cnbcQuotes(quotes.map((q) => q.symbol));
    for (const q of quotes) { const l = got.get(q.symbol); if (newer(l, q)) { const { fullName, ...rest } = l; Object.assign(q, rest); live = "CNBC"; } }
  } catch (e) { console.warn("Live quotes:", e.message); }
  if (settings.finnhubKey) {
    // Backup for stocks CNBC didn't give. Finnhub's free plan has no index or futures quotes.
    const todo = (feed?.stocks || []).filter((q) => !q.index && q.source !== "CNBC (live)");
    const results = await Promise.allSettled(todo.map((q) =>
      getJSON(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(q.symbol)}&token=${encodeURIComponent(settings.finnhubKey)}`)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled" && r.value?.c) {
        const v = r.value;
        Object.assign(todo[i], { price: v.c, change: v.d, changePct: v.dp, time: new Date(v.t * 1000).toISOString(), changeFromOpen: false,
          dayHigh: v.h, dayLow: v.l, prevClose: v.pc, source: "Finnhub (live)" });
        live = live ? live + " and Finnhub" : "Finnhub";
      }
    });
  }
  if (live) drawStocks(live);
}
async function loadBitcoin() {
  const box = $("#btcBox");
  try {
    const d = await getJSON("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true");
    const b = d.bitcoin, pct = b.usd_24h_change;
    lastBtc = { pct, usd: b.usd };
    const change = b.usd - b.usd / (1 + pct / 100);
    box.innerHTML = quoteHtml({ symbol: "BTC", name: "Bitcoin · 24 h change", price: b.usd, change, changePct: pct, spark: feed?.bitcoin?.spark, time: b.last_updated_at * 1000, source: "CoinGecko", yahoo: "BTC-USD" }, true);
    $("#mktUpdated").textContent = `BTC ${fmtTime(b.last_updated_at * 1000)}`;
  } catch {
    if (feed?.bitcoin) box.innerHTML = quoteHtml({ ...feed.bitcoin, symbol: "BTC", name: "Bitcoin (saved price)" }, true);
    else box.innerHTML = `<p class="error">Couldn't load the bitcoin price.</p>`;
  }
  box.classList.remove("loading");
  renderTiles();
}

// ---------- Editing a tab's own settings (commute, home search, teams, watchlist) ----------
// Each tab has a small "✎ Edit" panel; what's typed there is saved on this device only.
function fillTabForms() {
  for (const k of ["commuteFrom", "commuteTo", "homeArea", "redfinUrl", "homeMax", "sportsTeams", "watchStocks", "watchCrypto"]) {
    const el = $("#" + k);
    if (el) el.value = settings[k] ?? "";
  }
}
function openTabEdit(page, focus) {
  const box = { commute: "#commuteEdit", homes: "#homesEdit", sports: "#sportsEdit", markets: "#watchEdit" }[page];
  if (document.body.dataset.page !== page) location.hash = page;
  setTimeout(() => { $(box).open = true; focus && $(focus)?.focus(); }, 60);
}
document.addEventListener("submit", (e) => {
  const form = e.target.closest(".tab-form");
  if (!form) return;
  e.preventDefault();
  const v = (id) => $("#" + id).value.trim();
  const kind = form.dataset.edit;
  if (kind === "commute") {
    settings.commuteFrom = v("commuteFrom") || DEFAULTS.commuteFrom;
    settings.commuteTo = v("commuteTo");
    saveSettings(); loadCommute().then(renderBrief);
  } else if (kind === "homes") {
    settings.homeArea = v("homeArea") || DEFAULTS.homeArea;
    settings.homeMax = Number(v("homeMax")) || DEFAULTS.homeMax;
    settings.redfinUrl = isRedfinUrl(v("redfinUrl")) ? v("redfinUrl") : "";
    saveSettings(); renderHomes();
  } else if (kind === "sports") {
    settings.sportsTeams = v("sportsTeams");
    saveSettings(); renderSports();
  } else if (kind === "watch") {
    settings.watchStocks = v("watchStocks");
    settings.watchCrypto = v("watchCrypto");
    saveSettings(); renderWatchlist(); syncAlertPrefs?.();
  }
  fillTabForms();
  form.closest("details").open = false;
});

// ---------- Home tiles: small at-a-glance numbers ----------
let lastGas = null; // { price, change } of the U.S. weekly average, when there's an EIA key
function setTile(id, value, sub, cls = "") {
  const t = $("#" + id);
  if (!t) return;
  const v = t.querySelector(".tile-v");
  v.textContent = value; v.classList.remove("skel");
  const s = t.querySelector(".tile-s");
  s.textContent = sub; s.className = "tile-s " + cls;
}
const pctText = (p) => (p >= 0 ? "▲ " : "▼ ") + Math.abs(p).toFixed(2) + "%";
function renderTiles() {
  const btc = lastBtc?.usd ? { price: lastBtc.usd, pct: lastBtc.pct } : feed?.bitcoin ? { price: feed.bitcoin.price, pct: feed.bitcoin.changePct } : null;
  if (btc) setTile("tileBtc", fmtMoney(btc.price, 0), pctText(btc.pct) + " today", btc.pct >= 0 ? "up" : "down");
  else if (feed) setTile("tileBtc", "–", "Price unavailable");
  const q = (feed?.stocks || []).find((x) => x.symbol === "VTI") || (feed?.stocks || []).find((x) => !x.index);
  if (q) {
    $("#tileStock .tile-k").textContent = "📈 " + (q.label || q.symbol);
    setTile("tileStock", fmtPx(q, q.price), pctText(q.changePct), q.changePct >= 0 ? "up" : "down");
  } else if (feed) setTile("tileStock", "–", "After the next update");
  if (lastGas) setTile("tileGas", "$" + lastGas.price.toFixed(2), `U.S. avg · ${lastGas.change >= 0 ? "+" : ""}${lastGas.change.toFixed(2)} wk`, lastGas.change > 0 ? "down" : "up");
  else setTile("tileGas", "Near you", "Stations and prices ›");
  const games = feed?.sports || [];
  if (feed) {
    const picks = list(settings.sportsTeams).map((x) => x.toLowerCase());
    const rank = (g) => (picks.length && g.teams.some((t) => myTeam(t, picks)) ? 0 : 4) + (g.league === "NFL" ? 0 : 2) + (g.state === "in" ? 0 : 1); // your teams, then NFL, then live
    const g = games.slice().sort((a, b) => rank(a) - rank(b) || Math.abs(Date.parse(a.date) - Date.now()) - Math.abs(Date.parse(b.date) - Date.now()))[0];
    if (!g) setTile("tileScore", "–", "No games right now");
    else {
      const a = g.teams.find((t) => t.homeAway === "away") || g.teams[0], b = g.teams.find((t) => t !== a) || g.teams[1], abbr = (t) => t.abbr || t.name;
      const score = g.state === "pre" ? `${abbr(a)} @ ${abbr(b)}` : `${abbr(a)} ${a.score ?? ""} – ${b.score ?? ""} ${abbr(b)}`;
      const when = g.state === "in" ? "Live" : g.state === "post" ? "Final" : new Date(g.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
      setTile("tileScore", score, `${g.league} · ${when}`, g.state === "in" ? "down" : "");
    }
  }
}

// ---------- Homes ----------
function renderHomes() {
  const { city, state } = parseArea(settings.homeArea);
  const max = Number(settings.homeMax) || 450000;
  $("#homesMax").textContent = fmtMoney(max, 0);
  $("#homesPlace").textContent = city && state ? `${city}, ${state}` : settings.homeArea || "(not set)";
  const links = [];
  if (city && state) {
    const clean = city.replace(/[^A-Za-z0-9 -]/g, "").trim().replace(/\s+/g, "-");
    const slug = `${clean}_${state}`;
    links.push(["Realtor.com", `https://www.realtor.com/realestateandhomes-search/${encodeURIComponent(slug)}/type-single-family-home/price-na-${max}/sby-6`]);
    const zq = { usersSearchTerm: `${city}, ${state}`, filterState: {
      sort: { value: "days" }, price: { max }, tow: { value: false }, mf: { value: false }, con: { value: false },
      land: { value: false }, apa: { value: false }, manu: { value: false }, apco: { value: false } } };
    links.push(["Zillow", `https://www.zillow.com/${clean.toLowerCase()}-${state.toLowerCase()}/?searchQueryState=${encodeURIComponent(JSON.stringify(zq))}`]);
  }
  // Redfin: the user's own saved search if they pasted one, otherwise a built-in search
  // for areas whose Redfin city id we know. Redfin search links need that id.
  const REDFIN_CITIES = { "tampa,FL": "18142/FL/Tampa" };
  const redfinCity = REDFIN_CITIES[`${(city || "").toLowerCase()},${state}`];
  if (isRedfinUrl(settings.redfinUrl)) {
    links.push(["Redfin (your saved search)", settings.redfinUrl]);
  } else if (redfinCity) {
    links.push(["Redfin", `https://www.redfin.com/city/${redfinCity}/filter/property-type=house,max-price=${Math.round(max / 1000)}k,sort=lo-days`]);
  }
  $("#homeLinks").innerHTML = links.length
    ? links.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${n} <span>open ↗</span></a>`).join("")
    : `<p class="muted">Set the search area under ✎ Edit home search as "City, ST", for example Tampa, FL.</p>`;
}
const isRedfinUrl = (u) => /^https:\/\/(www\.)?redfin\.com\//i.test(u || "");
// "Tampa, FL" or "Tampa, Florida" -> { city: "Tampa", state: "FL" }
function parseArea(text = "") {
  const [city, st] = text.split(",").map((s) => s.trim());
  if (!city || !st) return {};
  const state = st.length === 2 ? st.toUpperCase()
    : Object.entries(STATES).find(([n]) => n.toLowerCase() === st.toLowerCase())?.[1];
  return state ? { city, state } : {};
}


// ---------- Commute and traffic ----------
// Addresses are looked up with OpenStreetMap's Nominatim (once per address, then saved),
// the drive estimate comes from the public OSRM router (no traffic), live traffic is a
// Waze map, and the Google Maps / Waze buttons give a live-traffic arrival time.
async function geocode(address) {
  const d = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(address)}`, { headers: { "accept-language": "en" } });
  if (!d.length) throw new Error(`couldn't find "${address}"`);
  return { lat: Number(d[0].lat), lon: Number(d[0].lon), label: address };
}
async function commuteGeo(key) {
  const addr = settings[key], geoKey = key + "Geo";
  if (!addr) return null;
  if (settings[geoKey]?.label === addr) return settings[geoKey];
  settings[geoKey] = await geocode(addr);
  saveSettings();
  return settings[geoKey];
}
const fmtDuration = (sec) => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
async function loadCommute() {
  const body = $("#commuteBody");
  const { commuteFrom: from, commuteTo: to } = settings;
  if (!to) {
    body.classList.remove("loading");
    body.innerHTML = `<p>Add your work address to see your commute.</p><button class="btn primary" id="commuteSetup">Add work address</button>`;
    $("#commuteSetup").onclick = () => openTabEdit("commute", "#commuteTo");
    $("#trafficMap").hidden = true;
    return;
  }
  const gm = (mode) => `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${mode}`;
  let a, b, estimate = "";
  try {
    [a, b] = await Promise.all([commuteGeo("commuteFrom"), commuteGeo("commuteTo")]);
    const r = await getJSON(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`);
    const route = r.routes?.[0];
    if (route) lastCommute = route.duration;
    if (route) estimate = `<div class="commute-time"><span class="big-num">${fmtDuration(route.duration)}</span> by car without traffic · ${(route.distance / 1609.34).toFixed(1)} mi</div>`;
  } catch (e) {
    estimate = `<p class="error">Couldn't estimate the drive (${esc(e.message)}). The buttons below still work.</p>`;
  }
  body.classList.remove("loading");
  body.innerHTML = `
    <div class="commute-route"><div><b>From</b> ${esc(from)}</div><div><b>To</b> ${esc(to)}</div></div>
    ${estimate}
    <div class="link-buttons commute-links">
      <a href="${esc(gm("driving"))}" target="_blank" rel="noopener">🚗 Drive time with live traffic <span>Google Maps ↗</span></a>
      ${b ? `<a href="https://waze.com/ul?ll=${b.lat},${b.lon}&navigate=yes" target="_blank" rel="noopener">🧭 Navigate <span>Waze ↗</span></a>` : ""}
      <a href="${esc(gm("transit"))}" target="_blank" rel="noopener">🚇 Metro and bus <span>Google Maps ↗</span></a>
    </div>`;
  $("#commuteUpdated").textContent = `Updated ${fmtTime(Date.now())}`;
  const map = $("#trafficMap");
  if (a && b) {
    // Center the live traffic map between home and work.
    const lat = ((a.lat + b.lat) / 2).toFixed(5), lon = ((a.lon + b.lon) / 2).toFixed(5);
    const km = Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) * 111;
    const zoom = km < 6 ? 13 : km < 15 ? 12 : km < 35 ? 11 : 10;
    const src = `https://embed.waze.com/iframe?zoom=${zoom}&lat=${lat}&lon=${lon}`;
    if (map.dataset.src !== src) map.src = map.dataset.src = src;
    map.hidden = false;
  } else map.hidden = true;
}


// ---------- Watchlist (symbols saved on this device) ----------
const list = (text) => (text || "").split(",").map((x) => x.trim()).filter(Boolean);
const CRYPTO_IDS = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", XRP: "ripple", DOGE: "dogecoin", ADA: "cardano", LTC: "litecoin", AVAX: "avalanche-2", DOT: "polkadot", LINK: "chainlink", SHIB: "shiba-inu", MATIC: "matic-network", BNB: "binancecoin", USDC: "usd-coin", USDT: "tether" };
async function renderWatchlist() {
  const box = $("#watchList");
  const stocks = list(settings.watchStocks).map((x) => x.toUpperCase());
  const coins = list(settings.watchCrypto);
  if (!stocks.length && !coins.length) {
    box.innerHTML = `<p class="muted">Add stocks or crypto with ✎ Edit watchlist above.</p>`; return;
  }
  const rows = [];
  if (coins.length) {
    const ids = coins.map((c) => CRYPTO_IDS[c.toUpperCase()] || c.toLowerCase());
    try {
      const d = await getJSON(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd&include_24hr_change=true`);
      ids.forEach((id, k) => {
        const c = d[id]; if (!c) { rows.push(`<p class="muted">${esc(coins[k])}: not found on CoinGecko.</p>`); return; }
        const pct = c.usd_24h_change || 0;
        rows.push(quoteHtml({ symbol: coins[k].toUpperCase(), name: "24 h change", price: c.usd, change: c.usd - c.usd / (1 + pct / 100), changePct: pct, time: Date.now(), source: "CoinGecko", yahoo: coins[k].toUpperCase() + "-USD" }));
      });
    } catch (e) { rows.push(`<p class="error">Crypto prices unavailable (${esc(e.message)}).</p>`); }
  }
  if (stocks.length) {
    let got = new Map();
    try { got = await cnbcQuotes(stocks); } catch (e) { console.warn("Live quotes:", e.message); }
    const missing = stocks.filter((sym) => !got.has(sym));
    const fh = new Map();
    if (missing.length && settings.finnhubKey) {
      const res = await Promise.allSettled(missing.map((sym) => getJSON(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(settings.finnhubKey)}`)));
      res.forEach((r, k) => { if (r.status === "fulfilled" && r.value?.c) fh.set(missing[k], r.value); });
    }
    for (const sym of stocks) {
      const l = got.get(sym), v = fh.get(sym);
      if (l) rows.push(quoteHtml({ symbol: sym, ...l, name: l.fullName || "Live" }));
      else if (v) rows.push(quoteHtml({ symbol: sym, name: "Live · Finnhub", price: v.c, change: v.d, changePct: v.dp, time: v.t * 1000, dayHigh: v.h, dayLow: v.l, prevClose: v.pc, source: "Finnhub (live)" }));
      else rows.push(`<p class="muted">${esc(sym)}: no price found. Check the symbol${settings.finnhubKey ? "" : ", or add a free Finnhub key in Settings as a backup"}.</p>`);
    }
  }
  box.innerHTML = rows.join("");
  if (typeof checkAlerts === "function") checkAlerts();
}

// ---------- Sports ----------
function myTeam(t, picks) {
  const hay = [t.name, t.short, t.abbr, t.location].filter(Boolean).map((x) => x.toLowerCase());
  return picks.some((p) => hay.some((h) => h === p || h.endsWith(" " + p) || h.includes(p) && p.length > 3));
}
function renderSports() {
  const body = $("#sportsBody");
  body.classList.remove("loading");
  renderTiles();
  const games = feed?.sports || [];
  const picks = list(settings.sportsTeams).map((x) => x.toLowerCase());
  if (!games.length) { body.innerHTML = `<p class="muted">Scores appear after the next scheduled update.</p>`; return; }
  const mine = (g) => picks.length && g.teams.some((t) => myTeam(t, picks));
  // NFL game day: every NFL game that starts today, or is still being played (a late game past midnight).
  const sportsDay = (t) => new Date(new Date(t).getTime() - 6 * 36e5).toDateString(); // a game day runs until 6 AM
  const today = sportsDay(Date.now());
  const order = { in: 0, pre: 1, post: 2 };
  const nfl = games.filter((g) => g.league === "NFL" && (g.state === "in" || sportsDay(g.date) === today))
    .sort((a, b) => (mine(b) - mine(a)) || (order[a.state] - order[b.state]) || (Date.parse(a.date) - Date.parse(b.date)));
  const yours = games.filter((g) => mine(g) && !nfl.includes(g));
  const groups = [];
  if (nfl.length) {
    const live = nfl.filter((g) => g.state === "in").length;
    groups.push([`🏈 NFL today${live ? ` · ${live} live` : ""}`, nfl]);
  }
  if (yours.length) groups.push(["Your teams", yours]);
  // Every other game being played right now, in any league.
  const shown = new Set([...nfl, ...yours]);
  const liveNow = games.filter((g) => g.state === "in" && !shown.has(g));
  if (liveNow.length && (picks.length || nfl.length)) groups.push([`🔴 Live now · ${liveNow.length}`, liveNow]);
  if (!picks.length && !nfl.length) groups.push(["Top games", games.filter((g) => g.state === "in").concat(games.filter((g) => g.state !== "in")).slice(0, 8)]);
  const fresh = live.at && Date.now() - live.at < 5 * 60e3 ? ` · ${games.some((g) => g.state === "in") ? "live, " : ""}updated ${new Date(live.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "";
  $("#sportsNote").textContent = (nfl.length ? `NFL game day · ${nfl.length} game${nfl.length === 1 ? "" : "s"}` : picks.length ? `${yours.length} game${yours.length === 1 ? "" : "s"} for your teams` : "Top games") + fresh;
  if (!groups.length) {
    body.innerHTML = `<p class="muted">None of your teams play in the current schedule window. <a href="#" id="sportsAll">Show all games</a></p>`;
    $("#sportsAll").onclick = (e) => { e.preventDefault(); drawGames(games.slice(0, 12), picks); };
    return;
  }
  const opened = [...body.querySelectorAll("li.game.open")].map((li) => li.dataset.game);
  body.innerHTML = groups.map(([title, gs]) => `<h3 class="sub">${esc(title)}</h3>${gamesHtml(gs, picks)}`).join("") +
    (picks.length ? "" : `<p class="muted">Add your teams with ✎ Your teams above to see their games here too.</p>`);
  // Games that were open stay open (with fresh details) after the automatic refresh.
  opened.forEach((id) => { const li = body.querySelector(`li.game[data-game="${CSS.escape(id)}"]`); if (li) openGame(li); });
}
// Tap a game: its details (scoring, leaders, highlights, stories, links), built with the scores.
function openGame(li) {
  const open = li.classList.toggle("open");
  li.setAttribute("aria-expanded", open);
  li.querySelector(".gdetail")?.remove();
  if (!open) return;
  const g = gameById.get(li.dataset.game) || {};
  const box = Object.assign(document.createElement("div"), { className: "gdetail" });
  li.append(box);
  fillGame(box, g);
  // Games under way (or just finished) get fresh scoring plays and leaders straight from ESPN.
  if (g.state !== "pre" && g.id && g.path) loadGameDetail(g).then((ok) => { if (ok && box.isConnected) fillGame(box, g); });
}
function fillGame(box, g) {
  const links = (g.links || []).map((l) => `<a class="chip" href="${esc(safeUrl(l.href))}" target="_blank" rel="noopener">${esc(l.text)}</a>`).join("");
  const facts = [g.broadcast && `📺 ${esc(g.broadcast)}`, g.venue && `🏟️ ${esc(g.venue)}`].filter(Boolean).join(" · ");
  const d = g.detail || {};
  let more = "";
  if (d.videos?.length) more += `<h4>▶ Highlights</h4><div class="vids">${d.videos.map((v) => `<a href="${esc(safeUrl(v.href))}" target="_blank" rel="noopener">${v.thumb ? `<img src="${esc(safeUrl(v.thumb))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-broken>` : ""}<span>${esc(v.title || "Video")}</span></a>`).join("")}</div>`;
  if (d.plays?.length) more += `<h4>Scoring</h4><ul class="plays">${d.plays.map((p) => `<li><span class="meta">Q${esc(p.period)} ${esc(p.clock)} · ${esc(p.team)}</span> ${esc(p.text)} <b>${esc(p.away)}–${esc(p.home)}</b></li>`).join("")}</ul>`;
  if (d.leaders?.length) more += `<h4>Leaders</h4><div class="leaders">${d.leaders.map((t) => `<div><b>${esc(t.team)}</b> ${t.items.map((c) => `${esc(c.cat)}: ${esc(c.name)} ${esc(c.value)}`).join(" · ")}</div>`).join("")}</div>`;
  if (d.news?.length) more += `<h4>Stories</h4><ul class="plays">${d.news.map((a) => `<li><a href="${esc(safeUrl(a.href))}" target="_blank" rel="noopener">${esc(a.title)}</a></li>`).join("")}</ul>`;
  if (!more) more = `<p class="muted">${g.state === "pre" ? "Highlights and scoring appear once the game starts." : "More details are on ESPN."}</p>`;
  box.innerHTML = `${g.headline ? `<p class="hl">${esc(g.headline)}</p>` : ""}${facts ? `<p class="meta">${facts}</p>` : ""}${more}<div class="music-links">${links}</div>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest(".gdetail a")) return; // let links open
  const li = e.target.closest("li.game[data-game]");
  if (li && !e.target.closest(".gdetail")) openGame(li);
});
document.addEventListener("keydown", (e) => {
  const li = e.target.closest?.("li.game[data-game]");
  if (li && (e.key === "Enter" || e.key === " ") && e.target === li) { e.preventDefault(); openGame(li); }
});
// The clock or result ("7:32 - 3rd", "Final"). Older feeds kept it in detail, which game details later replaced.
const gameStatus = (g) => g.status ?? (typeof g.detail === "string" ? g.detail : "");
function drawGames(games, picks) { $("#sportsBody").innerHTML = gamesHtml(games, picks); }
const gameById = new Map();
function gamesHtml(games, picks) {
  games.forEach((g) => g.id && gameById.set(String(g.id), g));
  return `<ul class="games">${games.map((g) => {
    const when = g.state === "pre" ? new Date(g.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : gameStatus(g);
    const teams = [...g.teams].sort((a) => (a.homeAway === "away" ? -1 : 1));
    return `<li class="game ${g.state}" tabindex="0" role="button" aria-expanded="false" data-game="${esc(g.id || "")}" data-path="${esc(g.path || "")}">
      <div class="lg">${esc(g.league)}<span class="${g.state === "in" ? "live" : ""}">${esc(g.state === "in" ? "LIVE · " + gameStatus(g) : when)}</span></div>
      ${teams.map((t) => `<div class="team${t.winner ? " won" : ""}${myTeam(t, picks) ? " mine" : ""}">
        ${t.logo ? `<img src="${esc(safeUrl(t.logo))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<span>${esc(t.name || t.abbr)}${g.possession && g.path?.startsWith("football") && String(g.possession) === String(t.id) ? ` <span class="poss" title="Has the ball">🏈</span>` : ""}${t.record ? ` <small class="rec">${esc(t.record)}</small>` : ""}</span>
        <b>${g.state === "pre" ? "" : esc(t.score ?? "")}</b></div>`).join("")}
      ${g.situation ? `<div class="sit">${esc(g.situation)}</div>` : ""}
      <div class="gmore">Details ▾</div>
    </li>`;
  }).join("")}</ul>`;
}

// ---------- Live scores ----------
// ESPN's scoreboard and game summary send CORS headers, so the app reads them directly for
// up-to-the-minute scores. The scheduled feed (which GitHub often runs hours apart) is the fallback.
const LEAGUES = [
  ["NFL", "football/nfl"], ["NBA", "basketball/nba"], ["MLB", "baseball/mlb"], ["NHL", "hockey/nhl"],
  ["WNBA", "basketball/wnba"], ["MLS", "soccer/usa.1"], ["College football", "football/college-football"],
  ["College basketball", "basketball/mens-college-basketball"],
].map(([label, path]) => ({ label, path }));
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
const LIVE_EVERY = 30 * 1000;
let live = { at: 0, games: new Map() }; // league label -> games, from the last direct read
let liveTimer = null;
function espnGame(ev, lg) {
  const comp = ev.competitions?.[0] || {};
  const st = comp.status || ev.status || {};
  return {
    league: lg.label, date: ev.date, name: ev.shortName || ev.name,
    state: st.type?.state, status: st.type?.shortDetail || "",
    link: ev.links?.[0]?.href || "", id: ev.id, path: lg.path,
    links: (ev.links || []).filter((l) => /^https:/.test(l.href || "")).slice(0, 5).map((l) => ({ text: l.text, href: l.href })),
    broadcast: [...new Set((comp.broadcasts || []).flatMap((b) => b.names || []))].join(", "),
    venue: comp.venue?.fullName || "",
    headline: comp.headlines?.[0]?.shortLinkText || comp.headlines?.[0]?.description || "",
    // Down and distance, or who has the ball, while a game is on.
    situation: st.type?.state === "in" ? comp.situation?.downDistanceText || "" : "",
    possession: st.type?.state === "in" ? comp.situation?.possession || "" : "",
    teams: (comp.competitors || []).map((c) => ({
      name: c.team?.displayName, short: c.team?.shortDisplayName, abbr: c.team?.abbreviation, id: c.team?.id ?? c.id,
      location: c.team?.location, logo: c.team?.logo, score: c.score, homeAway: c.homeAway, winner: !!c.winner,
      record: c.records?.[0]?.summary || "",
    })),
  };
}
// Put the directly read games in place of the feed's games for those leagues, keeping the
// feed's built details (highlights, stories) until fresher ones are loaded.
function applyLive() {
  if (!feed || !live.at || live.at < Date.parse(feed.generatedAt || 0)) return;
  const old = new Map((feed.sports || []).map((g) => [String(g.id), g]));
  const fresh = [...live.games.values()].flat().map((g) => ({ ...g, detail: g.detail || old.get(String(g.id))?.detail }));
  feed.sports = (feed.sports || []).filter((g) => !live.games.has(g.league)).concat(fresh).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}
// A game is worth watching closely if it's on, or due to start within 10 minutes (or should have).
const busy = (g) => g.state === "in" || (g.state === "pre" && Date.parse(g.date) < Date.now() + 10 * 60e3 && Date.parse(g.date) > Date.now() - 6 * 36e5);
async function loadLiveScores(onlyBusy = false) {
  const games = feed?.sports || [];
  const leagues = onlyBusy ? LEAGUES.filter((lg) => games.some((g) => g.league === lg.label && busy(g))) : LEAGUES;
  const got = await Promise.allSettled(leagues.map((lg) => getJSON(`${ESPN}${lg.path}/scoreboard`, { timeout: 10000 })
    .then((d) => [lg.label, (d.events || []).map((ev) => espnGame(ev, lg))])));
  const ok = got.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (ok.length) {
    const details = new Map([...live.games.values()].flat().filter((g) => g.detail).map((g) => [String(g.id), g.detail]));
    for (const [label, list] of ok) live.games.set(label, list.map((g) => ({ ...g, detail: details.get(String(g.id)) })));
    live.at = Date.now();
    if (!feed) feed = { sports: [], generatedAt: 0 };
    applyLive();
    renderSports();
    renderBrief?.();
  }
  scheduleLive();
  return ok.length > 0;
}
// While a game is on, check again every 30 seconds (only while the app is on screen).
function scheduleLive() {
  clearTimeout(liveTimer);
  if (!(feed?.sports || []).some(busy)) return;
  liveTimer = setTimeout(() => { if (document.hidden) scheduleLive(); else loadLiveScores(true); }, LIVE_EVERY);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && (feed?.sports || []).some(busy) && Date.now() - live.at > LIVE_EVERY) loadLiveScores(true);
});
// Scoring plays and leaders for one game, at most once a minute.
const detailAt = new Map();
async function loadGameDetail(g) {
  if (Date.now() - (detailAt.get(g.id) || 0) < 60e3) return false;
  detailAt.set(g.id, Date.now());
  try {
    const d = await getJSON(`${ESPN}${g.path}/summary?event=${encodeURIComponent(g.id)}`, { timeout: 12000 });
    const https = (u) => (/^https:\/\//.test(u || "") ? u : "");
    const old = g.detail || {};
    g.detail = {
      videos: (d.videos || []).map((v) => ({ title: v.headline || "", thumb: https(v.thumbnail), href: https(v.links?.web?.href) })).filter((v) => v.href).slice(0, 4),
      plays: (d.scoringPlays || []).slice(-8).map((p) => ({ period: p.period?.number ?? "", clock: p.clock?.displayValue || "", team: p.team?.abbreviation || "", text: p.text || "", away: p.awayScore ?? "", home: p.homeScore ?? "" })),
      leaders: (d.leaders || []).map((t) => ({ team: t.team?.abbreviation || "",
        items: (t.leaders || []).slice(0, 3).filter((c) => c.leaders?.[0]).map((c) => ({ cat: c.displayName || "", name: c.leaders[0].athlete?.shortName || c.leaders[0].athlete?.displayName || "", value: c.leaders[0].displayValue || "" })) }))
        .filter((t) => t.items.length),
      news: (d.news?.articles || []).map((a) => ({ title: a.headline || "", href: https(a.links?.web?.href) })).filter((a) => a.href).slice(0, 3),
    };
    if (!g.detail.videos.length && old.videos?.length) g.detail.videos = old.videos;
    for (const list of live.games.values()) for (const x of list) if (String(x.id) === String(g.id)) x.detail = g.detail;
    return true;
  } catch { return false; }
}

// ---------- Gas prices (EIA weekly averages; key saved on this device) ----------
const GAS_AREAS = [["NUS", "U.S. average"], ["R1Z", "Lower Atlantic (incl. Virginia, D.C. area and Florida)"], ["SFL", "Florida"]];
async function loadGas() {
  const body = $("#gasBody");
  const near = [settings.commuteFrom || settings.place.name, settings.homeArea].filter(Boolean);
  $("#gasLinks").innerHTML = [...new Set(near)].map((p) => `<a href="https://www.gasbuddy.com/home?search=${encodeURIComponent(p)}&fuel=1" target="_blank" rel="noopener">⛽ Cheapest stations near ${esc(p)} <span>GasBuddy ↗</span></a>`).join("");
  body.classList.remove("loading");
  if (!settings.eiaKey) {
    body.innerHTML = `<p class="muted">For weekly average prices, add a free EIA key in Settings (sign up at <a href="https://www.eia.gov/opendata/register.php" target="_blank" rel="noopener">eia.gov/opendata</a>, it arrives by email). Station prices work without it.</p>`;
    return;
  }
  try {
    const q = GAS_AREAS.map(([a]) => `facets[duoarea][]=${a}`).join("&");
    const d = await getJSON(`https://api.eia.gov/v2/petroleum/pri/gnd/data/?api_key=${encodeURIComponent(settings.eiaKey)}&frequency=weekly&data[0]=value&facets[product][]=EPMR&${q}&sort[0][column]=period&sort[0][direction]=desc&length=12`);
    const rows = d.response?.data || [];
    body.innerHTML = `<table class="gas">${GAS_AREAS.map(([a, label]) => {
      const pts = rows.filter((r) => r.duoarea === a);
      if (!pts.length) return "";
      const [now, prev] = pts;
      const ch = prev ? now.value - prev.value : 0;
      return `<tr><td>${esc(label)}</td><td class="px">$${Number(now.value).toFixed(2)}</td><td class="${ch > 0 ? "down" : "up"}">${prev ? (ch >= 0 ? "+" : "") + ch.toFixed(2) : ""}</td></tr>`;
    }).join("")}</table>`;
    const us = rows.filter((r) => r.duoarea === "NUS");
    lastGas = us[0] ? { price: Number(us[0].value), change: us[1] ? us[0].value - us[1].value : 0 } : null;
    renderTiles();
    $("#gasNote").textContent = rows[0] ? `Week of ${new Date(rows[0].period + "T12:00").toLocaleDateString([], { month: "short", day: "numeric" })}` : "";
  } catch (e) { body.innerHTML = `<p class="error">Couldn't load gas averages (${esc(e.message)}). Check the EIA key in Settings.</p>`; }
}

// ---------- Stations near you: gas (OpenStreetMap) and EV chargers (U.S. DOE / NLR) ----------
// Free station-by-station gas prices aren't available from any open source, so each gas station
// links to GasBuddy for its price. EV chargers come with the pricing their network reports.
const OVERPASS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const STATION_CACHE = "mydash.stations.v1";
const stationCache = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(STATION_CACHE) || "{}"); } catch { return {}; } })()));
let stationRun = 0;
let stationKind = "gas", stationMap = null, stationLayer = null, stationNear = "place";
function milesBetween(a, b) {
  const R = 3958.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function stationOrigins() {
  const out = [{ id: "place", label: settings.place.city || settings.place.name, lat: settings.place.lat, lon: settings.place.lon }];
  const h = settings.commuteFromGeo;
  if (h?.lat) out.push({ id: "home", label: "Home", lat: h.lat, lon: h.lon });
  const w = settings.commuteToGeo;
  if (w?.lat) out.push({ id: "work", label: "Work", lat: w.lat, lon: w.lon });
  return out;
}
async function overpassOne(url, query) {
  const r = await fetch(`${url}?data=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = JSON.parse(await r.text()); // a busy server answers with an error page, which fails here
  if (!Array.isArray(j.elements)) throw new Error("no data");
  return j;
}
async function overpass(query) {
  try { return await Promise.any(OVERPASS.slice(0, 2).map((u) => overpassOne(u, query))); }
  catch {}
  for (const u of OVERPASS.slice(2)) { try { return await overpassOne(u, query); } catch {} }
  throw new Error("the free map servers are busy");
}
async function gasStations(o) {
  const d = await overpass(`[out:json][timeout:25];nwr["amenity"="fuel"](around:8000,${o.lat},${o.lon});out center 60;`);
  return (d.elements || []).map((e) => {
    const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    return {
      lat, lon, name: t.brand || t.name || "Gas station", sub: t.brand && t.name && t.name !== t.brand ? t.name : "",
      addr: [street, t["addr:city"]].filter(Boolean).join(", "), zip: t["addr:postcode"] || "",
      extra: [t["fuel:diesel"] === "yes" ? "Diesel" : "", t.opening_hours === "24/7" ? "Open 24 hours" : "", t.shop === "convenience" || t["shop"] ? "Store" : ""].filter(Boolean).join(" · "),
    };
  }).filter((x) => x.lat != null);
}
async function evStations(o) {
  const key = settings.nlrKey || "DEMO_KEY";
  const d = await getJSON(`https://developer.nlr.gov/api/alt-fuel-stations/v1/nearest.json?api_key=${encodeURIComponent(key)}&latitude=${o.lat}&longitude=${o.lon}&radius=6&fuel_type=ELEC&status=E&access=public&limit=60`);
  return (d.fuel_stations || []).map((s) => ({
    lat: s.latitude, lon: s.longitude, name: s.station_name, sub: s.ev_network && s.ev_network !== "Non-Networked" ? s.ev_network : "",
    addr: [s.street_address, s.city].filter(Boolean).join(", "), zip: s.zip || "",
    ports: [s.ev_dc_fast_num ? `${s.ev_dc_fast_num} fast (DC)` : "", s.ev_level2_evse_num ? `${s.ev_level2_evse_num} Level 2` : ""].filter(Boolean).join(" · "),
    fast: !!s.ev_dc_fast_num, price: s.ev_pricing || "", hours: s.access_days_time || "",
  }));
}
async function loadStations() {
  const box = $("#stationList");
  if (!box) return;
  const origins = stationOrigins();
  const o = origins.find((x) => x.id === stationNear) || origins[0];
  $("#stationNear").innerHTML = origins.map((x) => `<button class="seg-btn${x.id === o.id ? " active" : ""}" data-near="${x.id}">Near ${esc(x.label)}</button>`).join("");
  document.querySelectorAll("#stationKind .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.kind === stationKind));
  const kind = stationKind, run = ++stationRun;
  const key = `${kind}:${o.lat.toFixed(3)},${o.lon.toFixed(3)}`;
  box.innerHTML = `<p class="muted">Finding ${kind === "gas" ? "gas stations" : "EV chargers"}…</p>`;
  let items;
  try {
    const hit = stationCache.get(key);
    // Stations rarely change: gas stations are kept for a week, chargers (and their prices) for a day.
    if (hit && Date.now() - hit.at < (kind === "gas" ? 7 * 864e5 : 864e5)) items = hit.items;
    else {
      items = await (kind === "gas" ? gasStations(o) : evStations(o));
      stationCache.set(key, { at: Date.now(), items });
      try { localStorage.setItem(STATION_CACHE, JSON.stringify(Object.fromEntries([...stationCache].slice(-8)))); } catch {}
    }
  } catch (e) {
    if (run !== stationRun) return;
    box.innerHTML = `<p class="error">Couldn't load ${kind === "gas" ? "gas stations" : "EV chargers"} right now (${esc(e.message)}). Try again in a minute.</p>`;
    return;
  }
  if (run !== stationRun) return;
  items = items.map((x) => ({ ...x, mi: milesBetween(o, x) })).sort((a, b) => a.mi - b.mi).slice(0, 25);
  drawStationMap(o, items);
  if (!items.length) { box.innerHTML = `<p class="muted">Nothing found within about 5 miles.</p>`; return; }
  box.innerHTML = `<ol class="stations">${items.map((x, i) => {
    const dir = `https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lon}`;
    const priceLink = stationKind === "gas" ? `<a class="chip" href="https://www.gasbuddy.com/home?search=${encodeURIComponent(x.zip || x.addr || o.label)}&fuel=1" target="_blank" rel="noopener">Prices on GasBuddy</a>` : "";
    return `<li data-i="${i}"><span class="num">${i + 1}</span><div>
      <div class="st-name">${esc(x.name)}${x.sub ? ` <small>${esc(x.sub)}</small>` : ""}</div>
      <div class="st-meta">${x.mi.toFixed(1)} mi${x.addr ? " · " + esc(x.addr) : ""}</div>
      ${stationKind === "ev" ? `<div class="st-meta">${esc(x.ports)}${x.hours ? " · " + esc(x.hours) : ""}</div><div class="st-price">${x.price ? "💲 " + esc(x.price) : "Price not listed. Check the network's app."}</div>` : x.extra ? `<div class="st-meta">${esc(x.extra)}</div>` : ""}
      <div class="music-links">${priceLink}<a class="chip" href="${dir}" target="_blank" rel="noopener">Directions</a></div>
    </div></li>`;
  }).join("")}</ol>`;
}
function drawStationMap(o, items) {
  const el = $("#stationMap");
  if (!el || typeof L === "undefined") return;
  if (!stationMap) {
    stationMap = L.map(el, { zoomControl: true, scrollWheelZoom: false });
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, detectRetina: true, attribution: "Tiles © Esri · Stations © OpenStreetMap contributors, U.S. DOE" }).addTo(stationMap);
  }
  stationLayer?.remove();
  stationLayer = L.layerGroup().addTo(stationMap);
  L.circleMarker([o.lat, o.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#3b82f6", fillOpacity: 1 }).bindTooltip(o.label).addTo(stationLayer);
  const pts = [[o.lat, o.lon]];
  items.forEach((x, i) => {
    const color = stationKind === "ev" ? (x.fast ? "#16a34a" : "#22c55e") : "#f59e0b";
    L.marker([x.lat, x.lon], { icon: L.divIcon({ className: "st-pin", html: `<span style="background:${color}">${i + 1}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }) })
      .bindPopup(`<b>${esc(x.name)}</b><br>${x.mi.toFixed(1)} mi${x.price ? "<br>" + esc(x.price) : ""}`).addTo(stationLayer);
    pts.push([x.lat, x.lon]);
  });
  setTimeout(() => { stationMap.invalidateSize(); stationMap.fitBounds(pts.slice(0, 13), { padding: [24, 24], maxZoom: 15 }); }, 50);
}
document.addEventListener("click", (e) => {
  const k = e.target.closest("#stationKind .seg-btn");
  if (k) { stationKind = k.dataset.kind; loadStations(); return; }
  const n = e.target.closest("#stationNear .seg-btn");
  if (n) { stationNear = n.dataset.near; loadStations(); }
});

// ---------- Morning brief (top of Home) ----------
let briefWx = null, briefWxLoading = false;
async function loadBriefWeather() {
  if (briefWxLoading) return;
  briefWxLoading = true;
  try {
    const { lat, lon } = settings.place;
    const p = new URLSearchParams({ latitude: lat, longitude: lon, timezone: "auto", forecast_days: 1,
      current: "temperature_2m,weather_code,is_day", daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      temperature_unit: settings.tempUnit });
    briefWx = { place: settings.place, ...(await getJSON(`https://api.open-meteo.com/v1/forecast?${p}`)) };
    renderBrief();
  } catch { /* the brief simply skips the weather line */ }
  finally { briefWxLoading = false; }
}
function renderBrief() {
  const h = new Date().getHours();
  $("#briefHello").textContent = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  $("#briefDate").textContent = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const items = [];
  if (!wxIsHome()) {
    if (briefWx && samePlace(briefWx.place, settings.place)) {
      const c = briefWx.current, dl = briefWx.daily;
      items.push(`${wxIcon(c.weather_code, c.is_day)} <b>${Math.round(c.temperature_2m)}°</b> and ${wxText(c.weather_code).toLowerCase()} in ${esc(settings.place.city || settings.place.name)}. High ${Math.round(dl.temperature_2m_max[0])}°, low ${Math.round(dl.temperature_2m_min[0])}°, ${dl.precipitation_probability_max[0] ?? 0}% chance of rain.`);
    } else loadBriefWeather();
  } else if (lastWeather) {
    const c = lastWeather.current, dl = lastWeather.daily;
    items.push(`${wxIcon(c.weather_code, c.is_day)} <b>${Math.round(c.temperature_2m)}°</b> and ${wxText(c.weather_code).toLowerCase()} in ${esc(settings.place.city || settings.place.name)}. High ${hiLo(dl, 0).hi}°, low ${hiLo(dl, 0).lo}°, ${dl.precipitation_probability_max[0] ?? 0}% chance of rain.`);
  }
  const alerts = wxIsHome() ? document.querySelectorAll("#wxAlerts summary") : [];
  if (alerts.length) items.push(`⚠️ <b>${esc(alerts[0].textContent.replace("⚠️", "").trim())}</b>`);
  const st = feed?.stocks || [];
  const idx = st.filter((q) => q.index).map((q) => `${esc(q.label)} ${q.changePct >= 0 ? "▲" : "▼"} ${Math.abs(q.changePct).toFixed(1)}%`);
  const btc = feed?.bitcoin;
  if (idx.length || btc) items.push(`📈 ${idx.join(", ")}${btc ? `${idx.length ? "; " : ""}bitcoin ${fmtMoney(btc.price, 0)}` : ""}.`);
  if (lastCommute) items.push(`🚗 About <b>${fmtDuration(lastCommute)}</b> to work without traffic. <a href="#commute">Check live traffic</a>`);
  if (typeof nextEventLine === "function") { const ev = nextEventLine(); if (ev) items.push(ev); }
  const picks = list(settings.sportsTeams).map((x) => x.toLowerCase());
  const game = picks.length && (feed?.sports || []).find((g) => g.teams.some((t) => myTeam(t, picks)) && g.state !== "post");
  if (game) items.push(`🏟️ ${esc(game.name)}: ${esc(game.state === "in" ? "live now, " + gameStatus(game) : new Date(game.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }))}`);
  const top = feed?.sections?.us?.items?.[0] || feed?.sections?.world?.items?.[0];
  if (top) items.push(`📰 <a href="${esc(safeUrl(top.link))}" target="_blank" rel="noopener">${esc(top.title)}</a>`);
  $("#briefList").innerHTML = items.map((x) => `<li>${x}</li>`).join("") || `<li class="muted">Loading…</li>`;
  const q = feed?.quote;
  const bq = $("#quote");
  if (q) { bq.hidden = false; bq.innerHTML = `“${esc(q.text)}” <cite>— ${esc(q.author)}</cite>${q.source === "ZenQuotes" ? ` <a class="fine" href="https://zenquotes.io/" target="_blank" rel="noopener">Quote by ZenQuotes</a>` : ""}`; }
}


// ---------- Alerts (notifications on this device) ----------
// Checked whenever data refreshes. The service worker repeats the check in the background where
// the browser allows it (installed app on Android). Each alert is sent once.
const ALERTED_KEY = "mydash.alerted.v1";
async function notify(tag, title, body, url = "./") {
  const sent = JSON.parse(localStorage.getItem(ALERTED_KEY) || "{}");
  if (sent[tag]) return;
  sent[tag] = Date.now();
  for (const [k, t] of Object.entries(sent)) if (Date.now() - t > 3 * 864e5) delete sent[k]; // forget after 3 days
  localStorage.setItem(ALERTED_KEY, JSON.stringify(sent));
  const reg = await navigator.serviceWorker?.getRegistration();
  const opts = { body, tag, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url } };
  if (reg) reg.showNotification(title, opts); else new Notification(title, opts);
}
function marketMoves() {
  const out = [];
  for (const q of feed?.stocks || []) if (q.symbol === "VTI" || q.index) out.push({ name: q.label || q.symbol, pct: q.changePct, day: (q.time || "").slice(0, 10) });
  if (lastBtc) out.push({ name: "Bitcoin", pct: lastBtc.pct, day: new Date().toISOString().slice(0, 10) });
  return out;
}
function checkAlerts() {
  if (!settings.alertsOn || !("Notification" in window) || Notification.permission !== "granted") return;
  const limit = Number(settings.alertMove) || 3;
  for (const m of marketMoves()) {
    if (Math.abs(m.pct) >= limit) notify(`move-${m.name}-${m.day}-${m.pct > 0 ? "up" : "down"}`, `${m.name} ${m.pct > 0 ? "up" : "down"} ${Math.abs(m.pct).toFixed(1)}%`, `${m.name} has moved ${m.pct.toFixed(2)}% today.`, "./#markets");
  }
  for (const a of lastAlerts) notify(`wx-${a.id}`, `⚠️ ${a.event}`, a.headline || "", "./#weather");
}
async function syncAlertPrefs() {
  // Share the alert settings with the service worker for background checks (stays on this device).
  const prefs = { alertsOn: settings.alertsOn, alertMove: settings.alertMove, lat: settings.place.lat, lon: settings.place.lon, country: settings.place.country };
  try { await (await caches.open("mydash-prefs")).put("prefs.json", new Response(JSON.stringify(prefs))); } catch {}
  const reg = await navigator.serviceWorker?.ready;
  if (settings.alertsOn && reg && "periodicSync" in reg) {
    try { await reg.periodicSync.register("mydash-alerts", { minInterval: 2 * 60 * 60 * 1000 }); } catch { /* only for installed apps */ }
  } else if (reg && "periodicSync" in reg) { try { await reg.periodicSync.unregister("mydash-alerts"); } catch {} }
}

// ---------- Settings dialog ----------
const STATES = { Alabama:"AL",Alaska:"AK",Arizona:"AZ",Arkansas:"AR",California:"CA",Colorado:"CO",Connecticut:"CT",Delaware:"DE","District of Columbia":"DC",Florida:"FL",Georgia:"GA",Hawaii:"HI",Idaho:"ID",Illinois:"IL",Indiana:"IN",Iowa:"IA",Kansas:"KS",Kentucky:"KY",Louisiana:"LA",Maine:"ME",Maryland:"MD",Massachusetts:"MA",Michigan:"MI",Minnesota:"MN",Mississippi:"MS",Missouri:"MO",Montana:"MT",Nebraska:"NE",Nevada:"NV","New Hampshire":"NH","New Jersey":"NJ","New Mexico":"NM","New York":"NY","North Carolina":"NC","North Dakota":"ND",Ohio:"OH",Oklahoma:"OK",Oregon:"OR",Pennsylvania:"PA","Rhode Island":"RI","South Carolina":"SC","South Dakota":"SD",Tennessee:"TN",Texas:"TX",Utah:"UT",Vermont:"VT",Virginia:"VA",Washington:"WA","West Virginia":"WV",Wisconsin:"WI",Wyoming:"WY","Puerto Rico":"PR" };
let pendingPlace = null, searchTimer, lastPlaceResults = { q: "", list: [] };
// Typed a city but didn't tap a result: use the best match, so Save still changes the location.
async function placeFromTyped() {
  const q = $("#placeSearch").value.trim();
  if (q.length < 2) return null;
  if (lastPlaceResults.q !== q || !lastPlaceResults.list.length) { clearTimeout(searchTimer); await searchPlaces(q); }
  return lastPlaceResults.q === q ? lastPlaceResults.list[0] || null : null;
}
function openSettings() {
  pendingPlace = null;
  $("#currentPlace").textContent = settings.place.name;
  $("#placeSearch").value = "";
  $("#placeResults").innerHTML = "";
  $("#tempUnit").value = settings.tempUnit;
  $("#theme").value = settings.theme || "auto";
  $("#windUnit").value = settings.windUnit;
  for (const k of ["eiaKey", "nlrKey", "googleClientId", "msClientId"]) $("#" + k).value = settings[k];
  $("#alertsOn").checked = settings.alertsOn;
  $("#alertMove").value = settings.alertMove;
  $("#finnhubKey").value = settings.finnhubKey;
  $("#settings").showModal();
}
// ---------- Weather places: tap to switch, add or remove (saved on this device) ----------
// Same place: the same name ("Arlington, VA"), or within a few miles. A city picked in Settings can
// have slightly different coordinates than the same city in the list, so names count too.
const placeKey = (x) => String(x?.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const samePlace = (a, b) => !!(a && b) && ((placeKey(a) && placeKey(a) === placeKey(b)) || (Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05));
function dedupeWxPlaces() {
  const out = [];
  for (const x of Array.isArray(settings.wxPlaces) ? settings.wxPlaces : []) if (x && x.lat != null && !out.some((y) => samePlace(x, y))) out.push(x);
  settings.wxPlaces = out;
}
function wxPlaceList() {
  const list = Array.isArray(settings.wxPlaces) ? settings.wxPlaces.slice() : [];
  if (!list.some((x) => samePlace(x, settings.place))) list.unshift(settings.place);
  if (!list.some((x) => samePlace(x, wxPlace()))) list.push(wxPlace());
  return list.slice(0, 8);
}
function renderWxPlaces() {
  const box = $("#wxPlaces");
  if (!box) return;
  const list = wxPlaceList();
  box.innerHTML = list.map((x, i) => {
    const on = samePlace(x, wxPlace()), home = samePlace(x, settings.place);
    return `<span class="chip place${on ? " on" : ""}"><button type="button" data-wx-place="${i}" aria-pressed="${on}"${home ? ' title="Your app location (Settings)"' : ""}>${home ? "🏠" : "📍"} ${esc(x.name)}</button>${on || home || list.length < 2 ? "" : `<button type="button" class="x" data-wx-remove="${i}" aria-label="Remove ${esc(x.name)}">×</button>`}</span>`;
  }).join("") + `<button type="button" class="chip" data-wx-add>＋ Add place</button>
    <div class="wx-add" hidden><input type="search" placeholder="Search a city, e.g. Raleigh, NC" autocomplete="off" aria-label="Search a city"><ul class="results"></ul></div>`;
}
function applyPlace(place) {
  // Only the Weather card moves; the app's location in Settings stays as it is.
  settings.wxPlace = samePlace(place, settings.place) ? null : place;
  if (!settings.wxPlaces.some((x) => samePlace(x, place))) settings.wxPlaces.push(place);
  saveSettings();
  renderWxPlaces();
  loadWeather().then(renderBrief);
  initMap(); loadRadar();
  if (!$("#windMap").hidden) switchMap("wind");
}
let wxSearchTimer = null;
document.addEventListener("click", (e) => {
  const pick = e.target.closest("[data-wx-place]");
  if (pick) { const x = wxPlaceList()[pick.dataset.wxPlace]; if (x && !samePlace(x, wxPlace())) applyPlace(x); return; }
  const rm = e.target.closest("[data-wx-remove]");
  if (rm) {
    const x = wxPlaceList()[rm.dataset.wxRemove];
    settings.wxPlaces = settings.wxPlaces.filter((y) => !samePlace(y, x));
    saveSettings(); renderWxPlaces(); return;
  }
  if (e.target.closest("[data-wx-add]")) {
    const add = $("#wxPlaces .wx-add");
    add.hidden = !add.hidden;
    if (!add.hidden) $("input", add).focus();
    return;
  }
  const res = e.target.closest("#wxPlaces .results [data-geo]");
  if (res) applyPlace(JSON.parse(res.dataset.geo));
});
document.addEventListener("input", (e) => {
  if (!e.target.matches("#wxPlaces .wx-add input, #news-local .local-add input")) return;
  clearTimeout(wxSearchTimer);
  const q = e.target.value, ul = e.target.nextElementSibling;
  wxSearchTimer = setTimeout(async () => {
    if (q.trim().length < 2) { ul.innerHTML = ""; return; }
    const [term, ...rest] = q.split(",").map((x) => x.trim());
    const hint = rest.join(" ").toLowerCase();
    try {
      const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=8&language=en&format=json`);
      let found = (d.results || []).map((r) => ({ r, p: placeFromGeo(r) }));
      if (hint) found.sort((a, b) => Number(matches(b, hint)) - Number(matches(a, hint)));
      ul.innerHTML = found.map(({ r, p }) => `<li><button type="button" data-geo="${esc(JSON.stringify(p))}">${esc(p.name)} <span class="muted">${esc(r.country_code === "US" ? r.admin2 || "" : r.country || "")}</span></button></li>`).join("") || `<li class="muted">No matches.</li>`;
    } catch (err) { ul.innerHTML = `<li class="error">Search failed (${esc(err.message)}).</li>`; }
  }, 300);
});

function placeFromGeo(r) {
  const state = r.country_code === "US" ? STATES[r.admin1] || "" : "";
  const name = state ? `${r.name}, ${state}` : [r.name, r.admin1, r.country].filter(Boolean).join(", ");
  return { name, lat: r.latitude, lon: r.longitude, city: r.country_code === "US" ? r.name : "", state, country: r.country_code };
}
async function searchPlaces(q) {
  const ul = $("#placeResults");
  if (q.trim().length < 2) { ul.innerHTML = ""; return; }
  // The geocoder matches a bare place name, so drop anything after a comma and use it to rank results.
  const [term, ...rest] = q.split(",").map((s) => s.trim());
  const hint = rest.join(" ").toLowerCase();
  try {
    const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=10&language=en&format=json`);
    let res = (d.results || []).map((r) => ({ r, p: placeFromGeo(r) }));
    if (hint) res.sort((a, b) => Number(matches(b, hint)) - Number(matches(a, hint)));
    lastPlaceResults = { q: q.trim(), list: res.map((x) => x.p) };
    ul.innerHTML = res.map(({ r, p }, i) => `<li><button type="button" data-i="${i}">${esc(p.name)} <span class="muted">${esc(r.country_code === "US" ? r.admin2 || "" : "")}</span></button></li>`).join("") || `<li class="muted">No matches.</li>`;
    ul.querySelectorAll("button").forEach((b) => b.onclick = () => {
      pendingPlace = res[b.dataset.i].p;
      $("#currentPlace").textContent = `${pendingPlace.name} (save to apply)`;
      ul.innerHTML = "";
    });
  } catch (e) { ul.innerHTML = `<li class="error">Search failed (${esc(e.message)}).</li>`; }
}
const matches = ({ r, p }, hint) => [p.state, r.admin1, r.country, r.country_code].some((x) => x && (x.toLowerCase() === hint || x.toLowerCase().startsWith(hint)));
function useGps() {
  if (!navigator.geolocation) return;
  $("#currentPlace").textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    let label = `${coords.latitude.toFixed(3)}, ${coords.longitude.toFixed(3)}`, city = "", state = "", country = "";
    try {
      const d = await getJSON(`https://api.weather.gov/points/${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`);
      const rl = d.properties.relativeLocation.properties;
      city = rl.city; state = rl.state; country = "US"; label = `${city}, ${state}`;
    } catch { /* outside the U.S. or offline: keep coordinates */ }
    pendingPlace = { name: label, lat: coords.latitude, lon: coords.longitude, city, state, country };
    $("#currentPlace").textContent = `${label} (save to apply)`;
  }, (e) => { $("#currentPlace").textContent = `Location unavailable: ${e.message}`; }, { timeout: 15000 });
}
async function onSettingsClose() {
  if ($("#settings").returnValue !== "save") return;
  if (!pendingPlace) pendingPlace = await placeFromTyped();
  const placeChanged = !!pendingPlace;
  if (pendingPlace) {
    settings.place = pendingPlace;
    settings.wxPlace = null;
    if (!settings.wxPlaces.some((x) => samePlace(x, pendingPlace))) settings.wxPlaces.push(pendingPlace);
  }
  settings.tempUnit = $("#tempUnit").value;
  settings.theme = $("#theme").value;
  window.applyTheme?.(settings.theme);
  settings.windUnit = $("#windUnit").value;
  for (const k of ["eiaKey", "nlrKey", "googleClientId", "msClientId"]) settings[k] = $("#" + k).value.trim();
  settings.alertMove = Number($("#alertMove").value) || DEFAULTS.alertMove;
  settings.alertsOn = $("#alertsOn").checked;
  if (settings.alertsOn && "Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().then((p) => { if (p !== "granted") { settings.alertsOn = false; saveSettings(); } syncAlertPrefs(); checkAlerts(); });
  }
  settings.finnhubKey = $("#finnhubKey").value.trim();
  saveSettings();
  renderWxPlaces();
  loadWeather();
  if (placeChanged) { initMap(); loadRadar(); }
  if (!$("#windMap").hidden) switchMap("wind");
  renderHomes();
  renderStocks();
  loadCommute().then(renderBrief);
  renderWatchlist();
  renderSports();
  loadGas();
  if (document.body.dataset.page === "gas") loadStations();
  if (document.body.dataset.page === "news-local") renderLocalNews();
  syncAlertPrefs();
  checkAlerts();
}


// ---------- Pages (one per tab) ----------
const PAGES = ["home", "calendar", "weather", "commute", "markets", "sports", "gas", "news-local", "news-tech", "news-world", "news-us", "news-music", "homes"];
function showPage(id) {
  if (id === "radar") id = "weather"; // radar and wind now live on the Weather page
  if (id === "news-markets") id = "markets"; // market news now lives on the Markets page
  if (!PAGES.includes(id)) id = "home"; // the all-in-one dashboard opens first
  document.body.dataset.page = id;
  document.querySelectorAll(".pages > section").forEach((s) => s.classList.toggle("current", (id === "home" && !s.hasAttribute("data-tab-only")) || s.id === id || s.dataset.pageOf === id));
  document.querySelectorAll(".tabs a").forEach((a) => {
    const on = a.dataset.page === id;
    a.classList.toggle("active", on);
    a.setAttribute("aria-selected", on);
    if (on && !document.body.classList.contains("more-open")) a.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  });
  // Phone bottom bar: light up the page, or "More" for pages that live in the More list.
  let inBar = false;
  document.querySelectorAll("#bottomBar a").forEach((a) => { const on = a.dataset.page === id; inBar ||= on; a.classList.toggle("active", on); a.toggleAttribute("aria-current", on); });
  $("#moreBtn")?.classList.toggle("active", !inBar);
  setMore(false);
  window.scrollTo(0, 0);
  if ((id === "weather" || id === "home") && map) setTimeout(() => map.invalidateSize(), 50); // the map was hidden, so re-measure it
  if (id === "gas") loadStations(); // looked up only when the Gas tab is open (results are kept for 30 minutes)
  // Moving between Home (your location) and Weather (its chosen place) reloads the card if they differ.
  if (wxShown && !samePlace(wxShown, wxPlace())) { loadWeather(); initMap(); loadRadar(); if (!$("#windMap").hidden) switchMap("wind"); }
}
// Opens or closes the phone's "More" list of pages.
function setMore(open) {
  document.body.classList.toggle("more-open", open);
  $("#moreBtn")?.setAttribute("aria-expanded", open);
}
// Changing pages crossfades where the browser supports it (and motion isn't turned down).
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");
function goToPage(id) {
  if (document.startViewTransition && !calmMotion.matches && !document.hidden) document.startViewTransition(() => showPage(id));
  else showPage(id);
}
function initPages() {
  if (document.startViewTransition) document.documentElement.classList.add("vt");
  addEventListener("hashchange", () => goToPage(location.hash.slice(1)));
  $("#moreBtn").addEventListener("click", () => setMore(!document.body.classList.contains("more-open")));
  document.addEventListener("click", (e) => { if (document.body.classList.contains("more-open") && (e.target.closest("#pageTabs a") || !e.target.closest("#pageTabs, #moreBtn"))) setMore(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") setMore(false); });
  showPage(location.hash.slice(1));
  // Swipe left or right to change pages on a phone (not on the map, which uses swipes to pan).
  let x0 = null, y0 = 0;
  document.addEventListener("touchstart", (e) => {
    x0 = e.target.closest(".map, .station-map, .hourly, .tabs, .bottom-bar, input, dialog") ? null : e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) {
      const i = PAGES.indexOf(document.body.dataset.page) + (dx < 0 ? 1 : -1);
      if (i >= 0 && i < PAGES.length) location.hash = PAGES[i];
    }
    x0 = null;
  }, { passive: true });
}

// ---------- App shell ----------
function refreshAll() {
  $("#today").textContent = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  Promise.allSettled([
    loadWeather(),
    loadFeed().then(() => { renderSports(); return Promise.all([loadBitcoin(), loadLiveScores()]); }).then(checkAlerts),
    loadCommute(),
  ]).then(renderBrief);
  renderWatchlist();
  loadGas();
  if (map) loadRadar();
}
let deferredInstall = null;
function initShell() {
  $("#refreshBtn").onclick = refreshAll;
  $("#settingsBtn").onclick = openSettings;
  $("#settings").addEventListener("close", onSettingsClose);
  $("#placeSearch").addEventListener("input", (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => searchPlaces(e.target.value), 300); });
  $("#useGps").onclick = useGps;
  // Enter in a Settings field must not close the dialog as "Cancel" (the first button). In the city
  // search it picks the best match instead.
  $("#settingsForm").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
    e.preventDefault();
    if (e.target.id === "placeSearch") {
      const p = await placeFromTyped();
      if (p) { pendingPlace = p; $("#currentPlace").textContent = `${p.name} (save to apply)`; $("#placeResults").innerHTML = ""; }
    }
  });
  $("#radarPlay").onclick = toggleRadarPlay;
  $("#radarSlider").oninput = (e) => showFrame(Number(e.target.value));
  document.querySelectorAll(".seg-btn").forEach((b) => (b.onclick = () => switchMap(b.dataset.map)));

  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; $("#installBtn").hidden = false; });
  $("#installBtn").onclick = async () => { deferredInstall?.prompt(); await deferredInstall?.userChoice; deferredInstall = null; $("#installBtn").hidden = true; };
  const setOnline = () => ($("#offline").hidden = navigator.onLine);
  addEventListener("online", () => { setOnline(); refreshAll(); });
  addEventListener("offline", setOnline);
  setOnline();

  // Refresh every 15 minutes, and when the app comes back to the foreground after 5 minutes.
  let last = Date.now();
  setInterval(() => { if (!document.hidden) { last = Date.now(); refreshAll(); } }, 15 * 60 * 1000);
  // Stock prices every minute while the market is open (futures every 5 minutes when it's closed).
  let lastQuotes = Date.now();
  setInterval(() => {
    if (document.hidden || !feed || Date.now() - lastQuotes < (marketOpen() ? 55 : 295) * 1000) return;
    lastQuotes = Date.now();
    renderStocks().then(() => renderBrief?.());
    if (marketOpen()) renderWatchlist();
  }, 60 * 1000);
  // Live games refresh every 30 seconds on their own (see loadLiveScores).
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - last > 5 * 60 * 1000) { last = Date.now(); refreshAll(); } });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    // When a new version is published, the new service worker takes over and the page reloads once to show it.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      if (!reg) return;
      reg.update();
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update(); });
    });
  }
}

// Each start-up step runs on its own, so one bad saved setting or a failed map can't stop the
// rest of the app from loading. Problems show at the top of the page so they can be reported.
function startupError(step, err) {
  console.error(`MyDash start-up step "${step}" failed:`, err);
  let box = $("#startupError");
  if (!box) {
    box = document.createElement("div");
    box.id = "startupError";
    box.setAttribute("role", "alert");
    document.body.prepend(box);
  }
  box.textContent = `Part of MyDash didn't load (${step}: ${err?.message || err}). Try Refresh. If it keeps happening, send a screenshot of this message.`;
}
for (const [step, fn] of [
  ["settings", () => { if (!Array.isArray(settings.wxPlaces)) settings.wxPlaces = DEFAULTS.wxPlaces.slice(); dedupeWxPlaces(); }],
  ["shell", initShell], ["pages", initPages], ["weather places", renderWxPlaces], ["tab forms", fillTabForms],
  ["alerts", syncAlertPrefs], ["homes", renderHomes], ["map", initMap], ["refresh", refreshAll],
]) {
  try { fn(); } catch (err) { startupError(step, err); }
}

// Hide news pictures that fail to load (no inline handlers, so the page can run under a strict content security policy).
document.addEventListener("error", (e) => { if (e.target.matches?.("img[data-hide-broken]")) e.target.remove(); }, true);
