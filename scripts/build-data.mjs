// Builds data/feed.json: stock quotes and news headlines.
// Runs in the GitHub Action on a schedule (no dependencies, Node 20+).
// Usage: node scripts/build-data.mjs [outputDir]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const outDir = process.argv[2] || "data";
const config = JSON.parse(await readFile(new URL("../config/sources.json", import.meta.url), "utf8"));
const UA = "Mozilla/5.0 (compatible; mydash-feed-builder/1.0; personal dashboard)";
const errors = [];

async function get(url, { timeout = 15000 } = {}) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "*/*" },
    signal: AbortSignal.timeout(timeout),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// ---------- RSS / Atom parsing (small, dependency free) ----------
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z0-9#]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const stripTags = (s) => decode(decode(s)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}
function attr(xml, tagName, attrName, where = "") {
  const re = new RegExp(`<${tagName}\\b[^>]*${where}[^>]*>`, "gi");
  for (const t of xml.match(re) || []) {
    const a = t.match(new RegExp(`\\b${attrName}\\s*=\\s*["']([^"']+)["']`, "i"));
    if (a) return decode(a[1]);
  }
  return "";
}
export function parseFeed(xml, source) {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b) => {
    const title = stripTags(tag(b, "title"));
    let link = stripTags(tag(b, "link"));
    if (!/^https?:/i.test(link)) link = attr(b, "link", "href", `rel=["']alternate["']`) || attr(b, "link", "href");
    if (!/^https?:/i.test(link)) link = stripTags(tag(b, "guid"));
    const dateStr = stripTags(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    const date = Date.parse(dateStr) || null;
    const summary = stripTags(tag(b, "description") || tag(b, "summary") || tag(b, "content")).slice(0, 280);
    const rawContent = decode(tag(b, "content:encoded") || tag(b, "description") || tag(b, "content"));
    let image =
      attr(b, "media:thumbnail", "url") ||
      attr(b, "media:content", "url") ||
      attr(b, "enclosure", "url", `type=["']image`) ||
      (rawContent.match(/<img[^>]+src=["']([^"']+)["']/i) || [])[1] ||
      "";
    if (!/^https:/i.test(image)) image = "";
    return { title, link, source, date: date ? new Date(date).toISOString() : null, summary, image };
  }).filter((i) => i.title && /^https?:/i.test(i.link));
}

// ---------- News sections ----------
async function buildSection(key, sec) {
  const filter = sec.filter ? new RegExp(sec.filter, "i") : null;
  const results = await Promise.allSettled(sec.feeds.map(async (f) => parseFeed(await get(f.url), f.name)));
  let items = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else errors.push(`${key}: ${sec.feeds[i].name} (${r.reason?.message || r.reason})`);
  });
  if (filter) items = items.filter((i) => filter.test(`${i.title} ${i.summary}`));
  const seen = new Set();
  items = items.filter((i) => {
    const k = i.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  items.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return { title: sec.title, items: items.slice(0, config.itemsPerSection || 12) };
}

// ---------- Stock quotes ----------
async function quoteYahoo(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`;
  const j = JSON.parse(await get(url));
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(j?.chart?.error?.description || "no data");
  const m = r.meta;
  const tz = m.exchangeTimezoneName || "America/New_York";
  const day = (sec) => new Date(sec * 1000).toLocaleDateString("en-CA", { timeZone: tz });
  const bars = (r.timestamp || [])
    .map((t, i) => ({ day: day(t), close: r.indicators?.quote?.[0]?.close?.[i] }))
    .filter((b) => typeof b.close === "number");
  const closes = bars.map((b) => b.close);
  const price = m.regularMarketPrice;
  // Previous close = the last daily close from before the day of the latest trade.
  const tradeDay = day(m.regularMarketTime || Date.now() / 1000);
  const prev = [...bars].reverse().find((b) => b.day < tradeDay)?.close ?? m.chartPreviousClose;
  return {
    symbol,
    name: m.longName || m.shortName || symbol,
    price,
    change: price - prev,
    changePct: ((price - prev) / prev) * 100,
    currency: m.currency || "USD",
    time: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    spark: closes.slice(-22),
    source: "Yahoo Finance",
  };
}
async function quoteStooq(symbol) {
  const STOOQ = { "^GSPC": "^spx", "^DJI": "^dji", "^IXIC": "^ndq" };
  const s = STOOQ[symbol] || (symbol.includes("-") ? symbol.replace("-", "").toLowerCase() : `${symbol.toLowerCase()}.us`);
  const csv = await get(`https://stooq.com/q/l/?s=${s}&f=sd2t2ohlc&h&e=csv`);
  const [, row] = csv.trim().split(/\r?\n/);
  const [, d, t, o, , , c] = row.split(",");
  const price = Number(c), open = Number(o);
  if (!price) throw new Error("no data");
  return { symbol, name: symbol, price, change: price - open, changePct: ((price - open) / open) * 100,
    changeFromOpen: true, currency: "USD", time: new Date(`${d}T${t}Z`).toISOString(), spark: [], source: "Stooq" };
}
async function quote(symbol) {
  try { return await quoteYahoo(symbol); }
  catch (e1) {
    try { return await quoteStooq(symbol); }
    catch (e2) { errors.push(`quote ${symbol}: ${e1.message}; fallback ${e2.message}`); return null; }
  }
}

// ---------- Main ----------
const sectionEntries = await Promise.all(
  Object.entries(config.sections).map(async ([k, s]) => [k, await buildSection(k, s)])
);
// Each entry is "VTI" or { symbol, label, index }. Indexes show as points, not dollars.
const stocks = (await Promise.all(config.stocks.map(async (entry) => {
  const e = typeof entry === "string" ? { symbol: entry } : entry;
  const q = await quote(e.symbol);
  return q && { ...q, label: e.label || e.symbol, index: !!e.index };
}))).filter(Boolean);
const btc = await quote("BTC-USD");

const out = {
  generatedAt: new Date().toISOString(),
  stocks,
  bitcoin: btc,
  sections: Object.fromEntries(sectionEntries),
  errors,
};
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "feed.json"), JSON.stringify(out));
console.log(`Wrote ${path.join(outDir, "feed.json")}: ${stocks.length} quotes, ` +
  sectionEntries.map(([k, s]) => `${k}=${s.items.length}`).join(" "));
if (errors.length) console.log("Problems:\n  " + errors.join("\n  "));
