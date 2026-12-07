// For every news page, count per outlet: stories, stories with a picture URL, and pictures that actually loaded.
const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 6000 } });
  const csp = [], errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text().slice(0, 200)));
  const feed = require(process.cwd() + "/data/feed.json");
  for (const pg of ["news-markets", "news-tech", "news-world", "news-us", "news-music", "sports"]) {
    await p.goto("http://localhost:8765/#" + pg);
    await p.waitForTimeout(8000);
    const r = await p.evaluate(() => {
      const out = {};
      for (const li of document.querySelectorAll(".pages > section.current li.story")) {
        const s = (out[li.dataset.src] ||= [0, 0]);
        s[0]++;
        const img = li.querySelector("img");
        if (img && img.complete && img.naturalWidth > 1) s[1]++;
      }
      return out;
    });
    const key = pg === "sports" ? "nfl" : pg.slice(5);
    const urls = {};
    for (const i of feed.sections[key].items) { const s = (urls[i.source] ||= [0, []]); if (i.image) s[0]++; else s[1].push(i.link.slice(0, 90)); }
    console.log("IMAGES", pg, Object.entries(r).map(([k, [n, ok]]) => `${k} ${ok}/${n} (url ${urls[k]?.[0]})${urls[k]?.[1].length ? " missing: " + urls[k][1].join(" ") : ""}`).join(" | "));
  }
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
