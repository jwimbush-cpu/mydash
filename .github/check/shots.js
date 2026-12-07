const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const errs = [], csp = [];
  for (const [name, vp] of [["desk", { width: 1280, height: 1600 }], ["phone", { width: 390, height: 1500 }]]) {
    const p = await b.newPage({ viewport: vp });
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text()));
    for (const pg of ["news-us", "news-tech", "news-music", "markets", "home"]) {
      await p.goto("http://localhost:8765/#" + pg);
      await p.waitForTimeout(pg === "home" ? 6000 : 3500);
      await p.screenshot({ path: `shots/${name}-${pg}.png` });
    }
    await p.goto("http://localhost:8765/#news-world");
    await p.waitForTimeout(3000);
    const chips = await p.$$("#news-world .src-filter .chip");
    if (chips[2]) { await chips[2].click(); await p.waitForTimeout(300); }
    console.log("FILTER", name, JSON.stringify(await p.evaluate(() => ({
      visible: [...document.querySelectorAll("#news-world li.story")].filter((l) => !l.hidden).map((l) => l.dataset.src),
      lead: document.querySelector("#news-world li.lead")?.dataset.src,
    }))));
    await p.screenshot({ path: `shots/${name}-filter.png` });
  }
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
