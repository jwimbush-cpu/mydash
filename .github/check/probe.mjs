// Second probe: GDELT (spaced), NREL, Overpass mirrors, ESPN game summary.
const O = "https://jwimbush-cpu.github.io";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tests = [
  ["gdelt-arl", "https://api.gdeltproject.org/api/v2/doc/doc?query=(%22Arlington%2C%20Virginia%22%20OR%20%22Arlington%20County%22)%20sourcecountry:US%20sourcelang:english&mode=artlist&format=json&maxrecords=20&sort=datedesc&timespan=3d"],
  ["gdelt-tpa", "https://api.gdeltproject.org/api/v2/doc/doc?query=(%22Tampa%2C%20Florida%22%20OR%20%22Tampa%20Bay%22)%20sourcecountry:US%20sourcelang:english&mode=artlist&format=json&maxrecords=20&sort=datedesc&timespan=3d"],
  ["nrel", "https://developer.nrel.gov/api/alt-fuel-stations/v1/nearest.json?api_key=DEMO_KEY&latitude=38.8816&longitude=-77.091&radius=5&fuel_type=ELEC&status=E&access=public&limit=20"],
  ["overpass-kumi", "https://overpass.kumi.systems/api/interpreter?data=" + encodeURIComponent('[out:json][timeout:20];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;')],
  ["overpass-main", "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent('[out:json][timeout:20];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;')],
  ["overpass-coffee", "https://overpass.private.coffee/api/interpreter?data=" + encodeURIComponent('[out:json][timeout:20];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;')],
  ["espn-summary", "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873107"],
];
for (const [name, url] of tests) {
  if (name.startsWith("gdelt")) await sleep(7000);
  try {
    const r = await fetch(url, { headers: { origin: O, "user-agent": "Mozilla/5.0 (compatible; mydash/1.0)" }, signal: AbortSignal.timeout(40000) });
    const t = await r.text();
    let sample = t.slice(0, 200).replace(/\s+/g, " ");
    try {
      const j = JSON.parse(t);
      if (name.startsWith("gdelt")) sample = `(n=${(j.articles || []).length}) ` + (j.articles || []).slice(0, 12).map((a) => `${a.domain}: ${a.title.slice(0, 55)} [${a.socialimage ? "img" : "-"}]`).join(" | ");
      if (name === "nrel") sample = `n=${j.total_results} ` + (j.fuel_stations || []).slice(0, 6).map((s) => `${s.station_name} | ${s.ev_network} | L2=${s.ev_level2_evse_num} DC=${s.ev_dc_fast_num} | price: ${s.ev_pricing}`).join(" || ");
      if (name.startsWith("overpass")) sample = `n=${j.elements.length} ` + j.elements.slice(0, 6).map((e) => `${e.tags?.brand || e.tags?.name} ${e.tags?.["addr:street"] || ""}`).join(" | ");
      if (name === "espn-summary") sample = JSON.stringify({ keys: Object.keys(j), videos: (j.videos || []).slice(0, 3).map((v) => [v.headline, v.links?.web?.href, v.thumbnail]), article: j.article?.headline, news: (j.news?.articles || []).slice(0, 2).map((a) => a.headline), leaders: (j.leaders || []).length, scoring: (j.scoringPlays || []).length }).slice(0, 1500);
    } catch {}
    console.log("PROBE", name, r.status, "ACAO=" + r.headers.get("access-control-allow-origin"), "|", sample);
  } catch (e) { console.log("PROBE", name, "ERR", e.message, e.cause?.code || ""); }
}
