const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 6000 } });
  const csp = [], errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text().slice(0, 200)));
  for (const pg of ["markets", "homes", "news-markets"]) {
    await p.goto("http://localhost:8765/#" + pg);
    await p.waitForTimeout(7000);
    console.log("PAGE", pg, JSON.stringify(await p.evaluate(() => {
      const cur = [...document.querySelectorAll(".pages > section.current")];
      const stories = [...document.querySelectorAll(".pages > section.current li.story")];
      return {
        page: document.body.dataset.page,
        sections: cur.map((s) => s.id),
        tabs: [...document.querySelectorAll(".tabs a")].map((a) => a.dataset.page).join(","),
        stories: stories.length,
        imgs: stories.filter((li) => { const i = li.querySelector("img"); return i && i.complete && i.naturalWidth > 1; }).length,
        sources: [...new Set(stories.map((li) => li.dataset.src))].join(", "),
        local: [...document.querySelectorAll(".pages > section.current .mine")].map((m) => m.textContent + ": " + m.closest("li").querySelector("a.ttl").textContent.slice(0, 70)).slice(0, 5),
      };
    })));
  }
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
