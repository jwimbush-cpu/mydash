const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 1400 } });
  const errs = [], csp = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text()));
  await p.addInitScript(() => localStorage.setItem("mydash.settings.v1", JSON.stringify({ sportsTeams: "Commanders, Eagles" })));
  await p.goto("http://localhost:8765/#sports");
  await p.waitForTimeout(5000);
  console.log("SPORTS", JSON.stringify(await p.evaluate(() => ({
    sections: [...document.querySelectorAll(".pages > section.current")].map((s) => s.id),
    stories: document.querySelectorAll("#sports-news li.story").length,
    mine: [...document.querySelectorAll("#sports-news .mine")].map((m) => m.closest("li").querySelector("a.ttl").textContent).slice(0, 4),
    first: [...document.querySelectorAll("#sports-news a.ttl")].slice(0, 5).map((a) => a.textContent),
    games: document.querySelectorAll("#sportsBody .game").length,
  }))));
  await p.goto("http://localhost:8765/#home");
  await p.waitForTimeout(3000);
  console.log("HOME", await p.evaluate(() => document.querySelector("#sports-news").classList.contains("current")));
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
