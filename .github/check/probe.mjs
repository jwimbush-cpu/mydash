// Temporary probe: higher-detail radar sources (public test place: Arlington, VA -> KLWX).
const O = "https://jwimbush-cpu.github.io";
const show = async (name, url) => {
  try {
    const r = await fetch(url, { headers: { origin: O }, signal: AbortSignal.timeout(30000) });
    const ct = r.headers.get("content-type");
    let body = "";
    if (/xml|text|json/.test(ct || "")) {
      const t = await r.text();
      const names = [...t.matchAll(/<Name>([^<]+)<\/Name>/g)].map((m) => m[1]).slice(0, 40).join(" ");
      const dims = [...t.matchAll(/<Dimension[^>]*name="time"[^>]*>([^<]{0,200})/g)].map((m) => m[1].slice(-120)).slice(0, 3).join(" || ");
      body = names ? `layers: ${names} | time: ${dims}` : t.slice(0, 300).replace(/\s+/g, " ");
    } else { const b = Buffer.from(await r.arrayBuffer()); body = `bytes=${b.length}`; }
    console.log("PROBE", name, r.status, ct, "ACAO=" + r.headers.get("access-control-allow-origin"), "|", body);
  } catch (e) { console.log("PROBE", name, "ERR", e.message); }
};
const bbox = "-77.3,38.7,-76.9,39.0"; // ~ 35 km box around Arlington
await show("nws-points-radar", "https://api.weather.gov/points/38.8816,-77.091");
for (const ws of ["klwx", "KLWX"]) await show("caps-" + ws, `https://opengeo.ncep.noaa.gov/geoserver/${ws}/ows?service=wms&version=1.3.0&request=GetCapabilities`);
await show("conus-bilinear", `https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true&srs=EPSG:4326&bbox=${bbox}&width=512&height=512&interpolations=bilinear`);
await show("iem-ridge-tile", "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/ridge::LWX-N0B-0/9/146/195.png");
await show("iem-ridge-json", "https://mesonet.agron.iastate.edu/json/radar.py?operation=list&product=N0B&radar=LWX&start=2026-12-07T02:00Z&end=2026-12-07T05:00Z");
