const { chromium } = require(process.cwd() + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 3000 }, timezoneId: "America/New_York" });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://localhost:8765/#weather", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(9000);
  for (const d of await p.$$("details.day summary")) await d.click();
  await p.waitForTimeout(500);
  console.log("ROWS", JSON.stringify(await p.evaluate(() => [...document.querySelectorAll("details.day")].map((d) => {
    const row = d.querySelector(".hl").innerText.replace(/\s+/g, " ");
    const pan = [...d.querySelectorAll(".dn-head span")].map((s) => s.textContent).join(" / ");
    return `${d.querySelector(".dn").textContent}: row ${row} | panels ${pan}`;
  }))));
  console.log("TOP", await p.evaluate(() => [...document.querySelectorAll(".wx-facts div")].find((x) => x.textContent.startsWith("High"))?.textContent));
  await p.goto("http://localhost:8765/#home", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(6000);
  console.log("BRIEF", await p.evaluate(() => document.querySelector("#briefList li")?.innerText));
  console.log("ERRORS", JSON.stringify(errs));
  await b.close();
})();
