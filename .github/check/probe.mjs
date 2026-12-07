// Probe candidate free data sources: status, CORS header for our origin, and a sample.
const O = "https://jwimbush-cpu.github.io";
const tests = [
  ["gdelt", "https://api.gdeltproject.org/api/v2/doc/doc?query=%22Arlington%2C%20Virginia%22%20sourcecountry:US%20sourcelang:english&mode=artlist&format=json&maxrecords=15&sort=datedesc&timespan=3d"],
  ["gnews-rss", "https://news.google.com/rss/search?q=Arlington+Virginia&hl=en-US&gl=US&ceid=US:en"],
  ["bing-rss", "https://www.bing.com/news/search?q=Arlington+Virginia&format=rss"],
  ["nrel", "https://developer.nrel.gov/api/alt-fuel-stations/v1/nearest.json?api_key=DEMO_KEY&latitude=38.8816&longitude=-77.091&radius=5&fuel_type=ELEC&status=E&access=public&limit=20"],
  ["ocm", "https://api.openchargemap.io/v3/poi/?output=json&latitude=38.8816&longitude=-77.091&distance=5&distanceunit=Miles&maxresults=10"],
  ["overpass", "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent('[out:json][timeout:20];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;')],
  ["yahoo-ES", "https://query1.finance.yahoo.com/v8/finance/chart/ES%3DF?range=5d&interval=1d"],
  ["espn-nfl", "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"],
];
for (const [name, url] of tests) {
  try {
    const r = await fetch(url, { headers: { origin: O, "user-agent": "Mozilla/5.0 (compatible; mydash/1.0)" }, signal: AbortSignal.timeout(25000) });
    const t = await r.text();
    let sample = t.slice(0, 200).replace(/\s+/g, " ");
    try {
      const j = JSON.parse(t);
      if (name === "gdelt") sample = (j.articles || []).slice(0, 8).map((a) => `${a.domain}: ${a.title.slice(0, 60)} [img ${a.socialimage ? "y" : "n"}]`).join(" | ") + ` (n=${(j.articles || []).length})`;
      if (name === "nrel") sample = `n=${j.total_results} ` + (j.fuel_stations || []).slice(0, 5).map((s) => `${s.station_name} | ${s.ev_network} | L2=${s.ev_level2_evse_num} DC=${s.ev_dc_fast_num} | price: ${s.ev_pricing}`).join(" || ");
      if (name === "overpass") sample = `n=${j.elements.length} ` + j.elements.slice(0, 6).map((e) => `${e.tags?.brand || e.tags?.name} ${e.tags?.["addr:street"] || ""}`).join(" | ");
      if (name === "yahoo-ES") { const m = j.chart.result[0].meta; sample = `${m.symbol} ${m.regularMarketPrice} t=${new Date(m.regularMarketTime * 1000).toISOString()} prev=${m.chartPreviousClose} hi=${m.regularMarketDayHigh} lo=${m.regularMarketDayLow} 52h=${m.fiftyTwoWeekHigh} vol=${m.regularMarketVolume} name=${m.shortName}`; }
      if (name === "espn-nfl") { const e = j.events.find((x) => x.status.type.state !== "pre") || j.events[0]; const c = e.competitions[0]; sample = JSON.stringify({ links: (e.links || []).map((l) => l.text + " " + l.href).slice(0, 4), headline: c.headlines?.[0], broadcast: c.broadcasts, venue: c.venue?.fullName, leaders: (c.leaders || []).map((l) => l.displayName + ": " + l.leaders?.[0]?.displayValue + " " + l.leaders?.[0]?.athlete?.shortName).slice(0, 3), records: c.competitors.map((x) => x.records?.[0]?.summary), situation: c.situation?.downDistanceText }).slice(0, 1200); }
    } catch {}
    console.log("PROBE", name, r.status, "ACAO=" + r.headers.get("access-control-allow-origin"), "|", sample);
  } catch (e) { console.log("PROBE", name, "ERR", e.message); }
}
