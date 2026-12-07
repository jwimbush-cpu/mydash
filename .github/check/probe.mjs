// Temporary real-data check of the new features (test places only: Arlington, VA, the public default).
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const feed = JSON.parse(readFileSync("data/feed.json", "utf8"));
console.log("CHECK futures", JSON.stringify((feed.futures || []).map((f) => [f.label, f.price, f.time, f.prevClose, f.yearHigh])));
console.log("CHECK stock0", JSON.stringify(feed.stocks?.[0]));
const nfl = (feed.sports || []).filter((g) => g.league === "NFL");
console.log("CHECK games", nfl.length, JSON.stringify(nfl.slice(0, 2).map((g) => [g.name, g.state, g.id, g.path, g.broadcast, g.venue, g.links?.length])));
console.log("CHECK detailCount", nfl.filter((g) => g.detail).length, JSON.stringify(nfl.find((g) => g.detail?.videos?.length)?.detail || {}).slice(0, 700));
console.log("CHECK localFeed", JSON.stringify(Object.fromEntries(Object.entries(feed.local || {}).map(([k, v]) => [k, v.length + " | " + v.slice(0, 6).map((i) => i.source + ": " + i.title.slice(0, 60)).join(" | ")]))));
console.log("CHECK errors", JSON.stringify(feed.errors).slice(0, 800));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1200, height: 1000 }, serviceWorkers: "block", timezoneId: "America/New_York" });
// Serve this branch's files at the real site address, so outside services see the real origin.
const BASE = "https://jwimbush-cpu.github.io/mydash/";
await ctx.route(BASE + "**", (r) => {
  let f = r.request().url().slice(BASE.length).split(/[?#]/)[0] || "index.html";
  return r.fulfill({ path: f });
});
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("CHECK PAGEERROR", e.message));
page.on("console", (m) => m.type() === "error" && console.log("CHECK CONSOLE", m.text().slice(0, 200)));
const txt = async (sel) => ((await page.textContent(sel).catch(() => "")) || "").replace(/\s+/g, " ").trim().slice(0, 600);
await page.goto("https://jwimbush-cpu.github.io/mydash/#markets", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(4000);
console.log("CHECK mktStatus", await txt("#mktStatus"), "| futures hidden", await page.$eval("#futuresWrap", (e) => e.hidden));
console.log("CHECK futuresList", await txt("#futuresList"));
await page.click("#stockList .quote");
console.log("CHECK quoteDetail", await txt("#stockList .qdetail"));
await page.goto("https://jwimbush-cpu.github.io/mydash/#sports"); await page.waitForTimeout(3000);
if (await page.$(".game[data-game]")) {
  await page.click(".game[data-game]"); await page.waitForTimeout(4000);
  console.log("CHECK gameDetail", await txt(".gdetail"));
} else console.log("CHECK no games");
await page.goto("https://jwimbush-cpu.github.io/mydash/#gas"); await page.waitForTimeout(45000);
console.log("CHECK gas", await txt("#stationList"));
await page.click('#stationNear .seg-btn');
await page.click('#stationKind [data-kind="ev"]'); await page.waitForTimeout(12000);
console.log("CHECK ev", await txt("#stationList"));
const shot = await page.screenshot({ type: "jpeg", quality: 45 });
console.log("CHECK shotlen", shot.length);
await page.goto("https://jwimbush-cpu.github.io/mydash/#news-local"); await page.waitForTimeout(20000);
console.log("CHECK local", await txt("#news-local"));
// The runner's shared address is often rate limited by the news index, so try once more after a pause.
await page.waitForTimeout(30000);
await page.evaluate(() => localStorage.removeItem("mydash.localnews.v1"));
await page.reload(); await page.waitForTimeout(20000);
console.log("CHECK local2", await txt("#news-local"));
await b.close();
