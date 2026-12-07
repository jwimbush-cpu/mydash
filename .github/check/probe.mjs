// Temporary radar check from the real site origin (public default place: Arlington, VA).
import { chromium } from "playwright";
const BASE = "https://jwimbush-cpu.github.io/mydash/";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 900, height: 900 }, serviceWorkers: "block", timezoneId: "America/New_York" });
await ctx.route(BASE + "**", (r) => r.fulfill({ path: r.request().url().slice(BASE.length).split(/[?#]/)[0] || "index.html" }));
await ctx.route("**/data/feed.json*", (r) => r.fulfill({ json: { sections: {}, stocks: [], sports: [] } }));
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("CHECK PAGEERROR", e.message));
const wms = [];
page.on("request", (r) => { const u = r.url(); if (u.includes("opengeo") && u.includes("GetMap")) wms.push(u.match(/geoserver\/([a-z]+)\//)?.[1]); });
await page.goto(BASE + "#weather", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(12000);
console.log("CHECK z7", await page.textContent("#radarTime"), "| requests", JSON.stringify(Object.fromEntries([...new Set(wms)].map((k) => [k, wms.filter((x) => x === k).length]))));
const el = await page.$("#radarMap");
await page.evaluate(() => map.setZoom(9));
await page.waitForTimeout(400);
wms.length = 0;
await page.waitForTimeout(20000);
console.log("CHECK z9", await page.textContent("#radarTime"), "| requests", JSON.stringify(Object.fromEntries([...new Set(wms)].map((k) => [k, wms.filter((x) => x === k).length]))));
console.log("CHECK SHOT9 " + (await el.screenshot({ type: "jpeg", quality: 60 })).toString("base64"));
// Pan to Tampa (another radar) while zoomed in.
await page.evaluate(() => map.setView([27.95, -82.46], 9));
await page.waitForTimeout(20000);
console.log("CHECK tampa", await page.textContent("#radarTime"));
await page.evaluate(() => map.setZoom(6));
await page.waitForTimeout(15000);
console.log("CHECK z6", await page.textContent("#radarTime"));
await b.close();
