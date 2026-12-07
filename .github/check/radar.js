const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const errs = [], csp = [], bad = [];
  for (const scheme of ["light", "dark"]) {
    const ctx = await b.newContext({ viewport: { width: 900, height: 1400 }, deviceScaleFactor: 2, colorScheme: scheme, timezoneId: "America/New_York" });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text().slice(0, 200)));
    p.on("response", (r) => r.status() >= 400 && bad.push(r.status() + " " + r.url().slice(0, 120)));
    await p.goto("http://localhost:8765/#weather", { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(12000);
    const info = await p.evaluate(() => ({
      radar: radarLayers.length,
      labelTiles: [...document.querySelectorAll(".leaflet-labels-pane img")].filter((i) => i.complete && i.naturalWidth).length,
      baseTiles: [...document.querySelectorAll(".leaflet-tile-pane img:not(.radar-frame)")].filter((i) => i.complete && i.naturalWidth).length,
      radarImgW: [...document.querySelectorAll(".radar-frame img, img.radar-frame")].map((i) => i.naturalWidth).find((w) => w) || [...document.querySelectorAll(".radar-frame")].length,
      radarSrc: (document.querySelector(".radar-frame img, img.radar-frame") || {}).src?.match(/WIDTH=\d+|width=\d+/i)?.[0],
    }));
    console.log("INFO", scheme, JSON.stringify(info));
    const box = await p.locator("#radarMap").boundingBox();
    const buf = await p.screenshot({ type: "jpeg", quality: 60, clip: { x: box.x + box.width / 2 - 220, y: box.y + box.height / 2 - 160, width: 440, height: 320 } });
    console.log("SHOT" + scheme + " " + buf.toString("base64"));
  }
  console.log("BAD", JSON.stringify(bad.slice(0, 10)));
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
