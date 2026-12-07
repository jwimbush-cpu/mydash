const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 3000 }, timezoneId: "America/New_York" });
  const p = await ctx.newPage();
  const errs = [], csp = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => /Content Security Policy/.test(m.text()) && csp.push(m.text().slice(0, 200)));
  await p.goto("http://localhost:8765/#weather");
  await p.waitForTimeout(9000);
  for (const d of await p.$$("details.day summary")) await d.click();
  await p.waitForTimeout(500);
  console.log("WX", JSON.stringify(await p.evaluate(() => ({
    nws: lastNws.periods.map((x) => x.name).join(", "),
    days: [...document.querySelectorAll("details.day")].map((d) => d.querySelector("summary").innerText.replace(/\s+/g, " ") + " || " +
      [...d.querySelectorAll(".dn-panel")].map((x) => x.innerText.replace(/\s+/g, " ").slice(0, 150)).join(" || ")),
  }))));
  console.log("CSP", JSON.stringify(csp));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
