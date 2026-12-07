// Temporary: open the Commute page with test addresses against the real services.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  p.on("response", (r) => { const u = r.url(); if (/nominatim|osrm|waze/.test(u)) console.log("HTTP", r.status(), u.split("?")[0], r.headers()["access-control-allow-origin"] || ""); });
  await p.addInitScript(() => localStorage.setItem("mydash.settings.v1", JSON.stringify({ commuteFrom: "Arlington, VA", commuteTo: "1600 Pennsylvania Ave NW, Washington, DC" })));
  await p.goto("http://localhost:8080/#commute");
  await p.waitForTimeout(12000);
  console.log("BODY:", (await p.textContent("#commuteBody")).replace(/\s+/g, " ").trim());
  console.log("IFRAME:", await p.getAttribute("#trafficMap", "src"), "hidden:", await p.$eval("#trafficMap", (e) => e.hidden));
  const f = p.frames().find((fr) => fr.url().includes("waze"));
  if (f) { await f.waitForTimeout(3000); console.log("WAZE frame title:", await f.title(), "| text:", (await f.evaluate(() => document.body.innerText)).slice(0, 120).replace(/\s+/g, " ")); }
  console.log("SAVED:", await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("mydash.settings.v1")).commuteToGeo)));
  await b.close();
})();
