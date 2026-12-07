// Fourth probe: Overpass mirrors (show error text), GDELT relevance with a city+state query.
const O = "https://jwimbush-cpu.github.io";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = '[out:json][timeout:25];nwr["amenity"="fuel"](around:6000,38.8816,-77.091);out center 40;';
const strip = (t) => t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const hosts = ["https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter"];
for (const h of hosts) {
  for (const mode of ["post", "get"]) {
    try {
      const opts = { headers: { origin: O, "user-agent": "Mozilla/5.0 (compatible; mydash/1.0)" }, signal: AbortSignal.timeout(40000) };
      let url = h;
      if (mode === "post") { opts.method = "POST"; opts.body = new URLSearchParams({ data: q }); }
      else url = h + "?data=" + encodeURIComponent(q);
      const r = await fetch(url, opts);
      const t = await r.text();
      let s = strip(t).slice(0, 260);
      try { const j = JSON.parse(t); s = `n=${j.elements.length} ` + j.elements.slice(0, 5).map((e) => `${e.tags?.brand || e.tags?.name} @${e.lat || e.center?.lat}`).join(" | "); } catch {}
      console.log("PROBE", h.split("/")[2], mode, r.status, "ACAO=" + r.headers.get("access-control-allow-origin"), "|", s);
    } catch (e) { console.log("PROBE", h.split("/")[2], mode, "ERR", e.message, e.cause?.code || ""); }
  }
}
const queries = ['"Arlington" "Virginia"', '"Tampa" "Florida"'];
for (const qq of queries) {
  for (let i = 0; i < 4; i++) {
    await sleep(20000);
    const u = "https://api.gdeltproject.org/api/v2/doc/doc?query=" + encodeURIComponent(qq + " sourcecountry:US sourcelang:english") + "&mode=artlist&format=json&maxrecords=75&sort=datedesc&timespan=3d";
    try {
      const r = await fetch(u, { headers: { origin: O } , signal: AbortSignal.timeout(40000) });
      const t = await r.text();
      if (r.status !== 200) { console.log("PROBE gdelt", qq, r.status); continue; }
      const a = JSON.parse(t).articles || [];
      const city = qq.split('"')[1];
      const hit = a.filter((x) => x.title.includes(city));
      console.log("PROBE gdelt", qq, "n=" + a.length, "titleHits=" + hit.length, "|", hit.slice(0, 10).map((x) => `${x.domain}: ${x.title.slice(0, 60)}`).join(" | "));
      console.log("PROBE gdelt-domains", qq, [...new Set(a.map((x) => x.domain))].slice(0, 30).join(" "));
      break;
    } catch (e) { console.log("PROBE gdelt ERR", e.message); }
  }
}
