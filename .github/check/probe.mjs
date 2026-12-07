// Third probe: NLR (renamed NREL) EV stations, Overpass POST to mirrors, GDELT with backoff.
const O = "https://jwimbush-cpu.github.io";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = '[out:json][timeout:20];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;';
const tests = [
  ["nlr", "https://developer.nlr.gov/api/alt-fuel-stations/v1/nearest.json?api_key=DEMO_KEY&latitude=38.8816&longitude=-77.091&radius=5&fuel_type=ELEC&status=E&access=public&limit=20"],
  ["overpass-kumi-post", "https://overpass.kumi.systems/api/interpreter", "data=" + encodeURIComponent(q)],
  ["overpass-coffee-post", "https://overpass.private.coffee/api/interpreter", "data=" + encodeURIComponent(q)],
  ["overpass-main-post", "https://overpass-api.de/api/interpreter", "data=" + encodeURIComponent(q)],
];
const gd = "https://api.gdeltproject.org/api/v2/doc/doc?query=(%22Arlington%2C%20Virginia%22%20OR%20%22Arlington%20County%22)%20sourcecountry:US%20sourcelang:english&mode=artlist&format=json&maxrecords=20&sort=datedesc&timespan=3d";
for (let i = 0; i < 4; i++) tests.push(["gdelt-try" + i, gd]);
for (const [name, url, body] of tests) {
  if (name.startsWith("gdelt")) await sleep(25000);
  try {
    const r = await fetch(url, { method: body ? "POST" : "GET", body, headers: { origin: O, "user-agent": "Mozilla/5.0 (compatible; mydash/1.0)", ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) }, signal: AbortSignal.timeout(40000) });
    const t = await r.text();
    let sample = t.slice(0, 300).replace(/\s+/g, " ");
    try {
      const j = JSON.parse(t);
      if (name.startsWith("gdelt")) sample = `(n=${(j.articles || []).length}) ` + (j.articles || []).slice(0, 12).map((a) => `${a.domain}: ${a.title.slice(0, 55)} [${a.socialimage ? "img" : "-"}]`).join(" | ");
      if (name === "nlr") sample = `n=${j.total_results} ` + (j.fuel_stations || []).slice(0, 6).map((s) => `${s.station_name} | ${s.ev_network} | L2=${s.ev_level2_evse_num} DC=${s.ev_dc_fast_num} | price: ${s.ev_pricing}`).join(" || ");
      if (name.startsWith("overpass")) sample = `n=${j.elements.length} ` + j.elements.slice(0, 6).map((e) => `${e.tags?.brand || e.tags?.name} ${e.tags?.["addr:street"] || ""}`).join(" | ");
    } catch {}
    console.log("PROBE", name, r.status, "ACAO=" + r.headers.get("access-control-allow-origin"), "|", sample);
    if (name.startsWith("gdelt") && r.status === 200) break;
  } catch (e) { console.log("PROBE", name, "ERR", e.message, e.cause?.code || ""); }
}
