// Temporary: open the app in a real browser and count radar pixels in every frame.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  await p.goto("http://localhost:8080/");
  await p.waitForTimeout(15000);
  const out = await p.evaluate(async () => {
    const rows = [];
    for (let i = 0; i < radarLayers.length; i++) {
      const layer = radarLayers[i];
      const imgs = Object.values(layer._tiles || {}).map((t) => t.el);
      let colored = 0, loaded = 0, failed = 0;
      for (const img of imgs) {
        try {
          const blob = await (await fetch(img.src)).blob();
          const bmp = await createImageBitmap(blob);
          const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext("2d");
          g.drawImage(bmp, 0, 0);
          const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
          for (let k = 3; k < d.length; k += 4) if (d[k] > 0) colored++;
          loaded++;
        } catch { failed++; }
      }
      rows.push({ frame: i, time: new Date(radarFrames[i].time).toISOString(), tiles: imgs.length, loaded, failed, coloredPixels: colored });
    }
    return rows;
  });
  console.table(out);
  const empty = out.filter((r) => r.coloredPixels === 0).length;
  console.log(`${out.length} frames, ${empty} with no radar pixels`);
  await b.close();
  process.exit(empty ? 1 : 0);
})();
