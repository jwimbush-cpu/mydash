const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 2000 }, timezoneId: "America/New_York", serviceWorkers: "block" });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem("mydash.settings.v1", JSON.stringify({ sportsTeams: "Commanders, Wizards" })));
  await p.goto("http://localhost:8765/#sports", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(5000);
  console.log("SPORTS", JSON.stringify(await p.evaluate(() => ({
    nflInFeed: (feed.sports || []).filter((g) => g.league === "NFL").map((g) => `${g.state} ${g.date} ${g.name}`),
    note: document.querySelector("#sportsNote").textContent,
    groups: [...document.querySelectorAll("#sportsBody h3")].map((h) => h.textContent + ": " + [...h.nextElementSibling.querySelectorAll("li")].map((li) => li.querySelector(".lg span").textContent + " " + [...li.querySelectorAll(".team")].map((s) => s.innerText.replace(/\s+/g, " ")).join(" v ")).join(" | ")),
  }))));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
