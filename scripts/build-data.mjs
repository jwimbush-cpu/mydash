// Builds data/feed.json: stock quotes and news headlines.
// Runs in the GitHub Action on a schedule (no dependencies, Node 20+).
// Usage: node scripts/build-data.mjs [outputDir]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const outDir = process.argv[2] || "data";
const config = JSON.parse(await readFile(new URL("../config/sources.json", import.meta.url), "utf8"));
const UA = "Mozilla/5.0 (compatible; mydash-feed-builder/1.0; personal dashboard)";
const errors = [];
const feedCounts = [];
const imageLog = [];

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
const goodImage = (u) => /^https:\/\//i.test(u || "") && !/pixel|tracking|spacer|1x1|feedburner|gravatar|\/blank\.|doubleclick/i.test(u);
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
    // Take the first real picture: skip tracking pixels and spacers some feeds put first.
    const image = [
      attr(b, "media:thumbnail", "url"),
      attr(b, "media:content", "url"),
      attr(b, "enclosure", "url", `type=["']image`),
      ...[...rawContent.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]),
    ].find(goodImage)?.replace(/(ichef\.bbci\.co\.uk\/ace\/standard\/)\d+/, "$1976") || ""; // BBC sends 240px; ask for a sharper size
    return { title, link, source, date: date ? new Date(date).toISOString() : null, summary, image };
  }).filter((i) => i.title && /^https?:/i.test(i.link));
}

// ---------- News sections ----------
// ESPN's news API (JSON) has fresher NFL stories than its old RSS feed.
function parseEspnNews(text, source) {
  return (JSON.parse(text).articles || []).map((a) => ({
    title: a.headline || "", link: a.links?.web?.href || "", source,
    date: a.published || null, summary: (a.description || "").slice(0, 280),
    image: (a.images || []).map((im) => im.url).find((u) => /^https:/i.test(u || "")) || "",
  })).filter((i) => i.title && /^https:/i.test(i.link));
}

// Headlines are mixed across sources: newest first from each, taken in turn, so no one outlet fills the page.
async function buildSection(key, sec) {
  const filter = sec.filter ? new RegExp(sec.filter, "i") : null;
  const maxAge = (sec.maxAgeDays || 3) * 864e5;
  const results = await Promise.allSettled(sec.feeds.map(async (f) => f.type === "espn" ? parseEspnNews(await get(f.url), f.name) : parseFeed(await get(f.url), f.name)));
  const seen = new Set();
  const perSource = [];
  const counts = [];
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") { errors.push(`${key}: ${sec.feeds[i].name} (${r.reason?.message || r.reason})`); return; }
    let items = r.value.filter((it) => !it.date || Date.now() - Date.parse(it.date) < maxAge);
    if (filter) items = items.filter((it) => filter.test(`${it.title} ${it.summary}`));
    if (sec.feeds[i].local) items = items.map((it) => ({ ...it, local: sec.feeds[i].local }));
    if (sec.feeds[i].filter) { const f = new RegExp(sec.feeds[i].filter, "i"); items = items.filter((it) => f.test(`${it.title} ${it.summary}`)); } // general local news: keep only matching stories
    items.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    items = items.filter((it) => {
      const k = it.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    counts.push(`${sec.feeds[i].name}=${items.length}`);
    if (items.length) perSource.push(items);
  });
  const want = config.itemsPerSection || 18;
  const picked = [];
  for (let round = 0; picked.length < want && perSource.some((l) => l.length > round); round++) {
    for (const list of perSource) if (list[round] && picked.length < want) picked.push(list[round]);
  }
  // Lead with the newest story that has a picture, then newest first.
  picked.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const lead = picked.findIndex((it) => it.image);
  if (lead > 0) picked.unshift(...picked.splice(lead, 1));
  feedCounts.push(`${key}: ${counts.join(" ")}`);
  return { title: sec.title, items: picked };
}

// Many feeds (TechCrunch, CNBC, CBS, Al Jazeera, DW...) send no picture. For the stories
// actually shown, read the article page's own preview image (og:image), a few at a time.
async function imageWorks(u) {
  try {
    const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, signal: AbortSignal.timeout(8000) });
    const ok = r.ok && /^image\//i.test(r.headers.get("content-type") || "");
    r.body?.cancel().catch(() => {});
    return ok;
  } catch { return false; }
}
async function addPageImages(items) {
  // Some outlets' feed pictures can't be shown on other sites; check each one and drop those.
  await Promise.all(items.filter((i) => i.image).map(async (i) => { if (!(await imageWorks(i.image))) { imageLog.push(`blocked ${i.source}: ${i.image.slice(0, 80)}`); i.image = ""; } }));
  const todo = items.filter((i) => !i.image && !/^https:\/\/news\.google\.com\//.test(i.link)); // Google News links are redirect pages with Google's own picture
  let found = 0;
  const work = async () => {
    for (let i; (i = todo.shift()); ) {
      try {
        const res = await fetch(i.link, { headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(8000), redirect: "follow" });
        if (!res.ok) continue;
        const html = (await res.text()).slice(0, 400000);
        const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*>/gi) || [];
        for (const t of m) {
          const c = t.match(/content=["']([^"']+)["']/i);
          let u = c ? decode(c[1]) : "";
          if (u.startsWith("//")) u = "https:" + u;
          if (goodImage(u) && (await imageWorks(u))) { i.image = u; found++; break; }
        }
      } catch { /* no picture is fine */ }
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  return found;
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
    // For the tap-to-open details.
    prevClose: prev, dayHigh: m.regularMarketDayHigh ?? null, dayLow: m.regularMarketDayLow ?? null,
    yearHigh: m.fiftyTwoWeekHigh ?? null, yearLow: m.fiftyTwoWeekLow ?? null, volume: m.regularMarketVolume ?? null,
    exchange: m.fullExchangeName || m.exchangeName || "",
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


// ---------- Sports scores (ESPN's public scoreboard; browsers can't read it directly) ----------
async function buildSports() {
  const leagues = config.sports || [];
  const out = [];
  await Promise.all(leagues.map(async (lg) => {
    try {
      const d = JSON.parse(await get(`https://site.api.espn.com/apis/site/v2/sports/${lg.path}/scoreboard`));
      for (const ev of d.events || []) {
        const comp = ev.competitions?.[0] || {};
        out.push({
          league: lg.label,
          date: ev.date,
          name: ev.shortName || ev.name,
          state: comp.status?.type?.state || ev.status?.type?.state, // pre | in | post
          detail: comp.status?.type?.shortDetail || ev.status?.type?.shortDetail || "",
          link: ev.links?.[0]?.href || "",
          // For the tap-to-open details: the app loads the full game summary from ESPN with these.
          id: ev.id, path: lg.path,
          links: (ev.links || []).filter((l) => /^https:/.test(l.href || "")).slice(0, 5).map((l) => ({ text: l.text, href: l.href })),
          broadcast: [...new Set((comp.broadcasts || []).flatMap((b) => b.names || []))].join(", "),
          venue: comp.venue?.fullName || "",
          headline: comp.headlines?.[0]?.shortLinkText || comp.headlines?.[0]?.description || "",
          teams: (comp.competitors || []).map((c) => ({
            name: c.team?.displayName, short: c.team?.shortDisplayName, abbr: c.team?.abbreviation,
            location: c.team?.location, logo: c.team?.logo, score: c.score, homeAway: c.homeAway, winner: !!c.winner,
            record: c.records?.[0]?.summary || "",
          })),
        });
      }
    } catch (e) { errors.push(`sports ${lg.label}: ${e.message}`); }
  }));
  out.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  return out;
}

// ---------- Game details (ESPN's game summary; browsers can't read it, CORS) ----------
// For each game that has started or starts within two days: highlight videos, scoring plays,
// leaders and stories, kept small. The app shows them when a game is tapped.
async function addGameDetails(games) {
  const soon = Date.now() + 2 * 864e5;
  const todo = games.filter((g) => g.id && g.path && (g.state !== "pre" || Date.parse(g.date) < soon)).slice(0, 40);
  const https = (u) => /^https:\/\//.test(u || "") ? u : "";
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (g) => {
      try {
        const d = JSON.parse(await get(`https://site.api.espn.com/apis/site/v2/sports/${g.path}/summary?event=${encodeURIComponent(g.id)}`));
        g.detail = {
          videos: (d.videos || []).map((v) => ({ title: v.headline || "", thumb: https(v.thumbnail), href: https(v.links?.web?.href) })).filter((v) => v.href).slice(0, 4),
          plays: (d.scoringPlays || []).slice(-8).map((p) => ({ period: p.period?.number ?? "", clock: p.clock?.displayValue || "", team: p.team?.abbreviation || "", text: p.text || "", away: p.awayScore ?? "", home: p.homeScore ?? "" })),
          leaders: (d.leaders || []).map((t) => ({ team: t.team?.abbreviation || "",
            items: (t.leaders || []).slice(0, 3).filter((c) => c.leaders?.[0]).map((c) => ({ cat: c.displayName || "", name: c.leaders[0].athlete?.shortName || c.leaders[0].athlete?.displayName || "", value: c.leaders[0].displayValue || "" })) }))
            .filter((t) => t.items.length),
          news: (d.news?.articles || []).map((a) => ({ title: a.headline || "", href: https(a.links?.web?.href) })).filter((a) => a.href).slice(0, 3),
        };
      } catch (e) { errors.push(`game ${g.name}: ${e.message}`); }
    }));
  }
}

// ---------- Local news for the public default places (Google News search) ----------
// Places a person adds in Settings stay on their device; the app looks those up itself.
const STATE_NAMES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
// Bing News first: its links lead to the outlet's own page (so the story's picture can be read)
// and it sends a thumbnail. Google News is the fallback; its links are Google redirect pages.
function parseBing(xml) {
  return (xml.match(/<item\b[\s\S]*?<\/item>/gi) || []).map((b) => {
    let link = stripTags(tag(b, "link"));
    const real = link.match(/[?&]url=([^&]+)/);
    if (real) link = decodeURIComponent(real[1]);
    let thumb = stripTags(tag(b, "News:Image")).replace(/^http:/, "https:");
    if (thumb) thumb += (thumb.includes("?") ? "&" : "?") + "w=800&h=450&c=7"; // a sharper crop than the default
    const date = Date.parse(stripTags(tag(b, "pubDate")));
    return { title: stripTags(tag(b, "title")), link, source: stripTags(tag(b, "News:Source")) || (link.split("/")[2] || "").replace(/^www\./, ""),
      date: date ? new Date(date).toISOString() : null, summary: stripTags(tag(b, "description")).slice(0, 280), image: "", thumb };
  });
}
function parseGoogleNews(xml) {
  return (xml.match(/<item\b[\s\S]*?<\/item>/gi) || []).map((b) => {
    const source = stripTags(tag(b, "source")) || "Google News";
    let title = stripTags(tag(b, "title"));
    if (title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const date = Date.parse(stripTags(tag(b, "pubDate")));
    return { title, link: stripTags(tag(b, "link")), source, date: date ? new Date(date).toISOString() : null, image: "" };
  });
}
async function buildLocal() {
  const out = {};
  await Promise.all((config.localNews?.places || []).map(async (entry) => {
    const place = entry.name || entry;
    const [city, st] = place.split(",").map((x) => x.trim());
    const stName = STATE_NAMES[(st || "").toUpperCase()] || st || "";
    const q = entry.query || `"${city}, ${st}" OR "${city}, ${stName}"`;
    let items = [], from = "";
    try {
      items = parseBing(await get(`https://www.bing.com/news/search?q=${encodeURIComponent(q)}&qft=interval%3d%227%22&form=PTFTNR&format=rss&setlang=en-US&cc=US`));
      from = "bing";
    } catch (e) { errors.push(`local ${place} (Bing): ${e.message}`); }
    try { items = items.concat(parseGoogleNews(await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:3d")}&hl=en-US&gl=US&ceid=US:en`))); from += "+google"; }
    catch (e) { errors.push(`local ${place} (Google News): ${e.message}`); }
    // Only stories that name the place (Bing is looser with the search words than Google).
    const must = new RegExp(entry.match || city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    items = items.filter((i) => must.test(`${i.title} ${i.summary || ""}`));
    const seen = new Set();
    const maxAge = 4 * 864e5;
    items = items.filter((i) => {
      const k = i.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
      // Skip obituaries, home listings and school sports video pages; they crowd out the news.
      if (!i.title || !/^https:/.test(i.link) || seen.has(k) || (i.date && Date.now() - Date.parse(i.date) > maxAge)
        || /obituar|^legacy|maxpreps|nfhs network|realtor\.com|zillow|redfin|homes\.com/i.test(`${i.title} ${i.source} ${i.link}`)) return false;
      seen.add(k); return true;
    }).sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    // The area's own outlets (their feeds come with pictures) first, then up to 8 more found by search.
    const outlets = entry.feeds?.length ? (await buildSection(`local ${place}`, { title: place, feeds: entry.feeds, maxAgeDays: 3 })).items : [];
    const have = new Set(outlets.map((i) => i.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60)));
    const per = {};
    for (const i of outlets) per[i.source] = (per[i.source] || 0) + 1;
    const extra = items.filter((i) => !have.has(i.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60)) && (per[i.source] = (per[i.source] || 0) + 1) <= 4).slice(0, 8);
    out[place] = [...outlets, ...extra].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)).slice(0, 26);
    feedCounts.push(`local ${place}: ${out[place].length} from ${from}`);
  }));
  return out;
}

// Google News links lead to a Google page, so its stories have no picture. Look each one up by
// its headline in Bing News, which gives the outlet's own address (whose picture can be read)
// and a thumbnail.
async function matchOnBing(items) {
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 50);
  const todo = items.filter((i) => /^https:\/\/news\.google\.com\//.test(i.link)).slice(0, 30);
  let found = 0;
  const work = async () => {
    for (let i; (i = todo.shift()); ) {
      try {
        const hits = parseBing(await get(`https://www.bing.com/news/search?q=${encodeURIComponent(`"${i.title}"`)}&format=rss&setlang=en-US&cc=US`));
        const hit = hits.find((h) => norm(h.title) === norm(i.title) || (norm(i.title).length > 30 && norm(h.title).startsWith(norm(i.title).slice(0, 30))));
        if (hit && /^https:/.test(hit.link)) { i.link = hit.link; i.thumb = hit.thumb; if (!i.summary) i.summary = hit.summary; found++; }
      } catch { /* the Google link and no picture */ }
    }
  };
  await Promise.all(Array.from({ length: 3 }, work));
  return found;
}

// ---------- Picture check ----------
// Every news list should mostly have pictures. If a section falls below the bar, the run says so
// in the feed's errors and as a warning on the GitHub run, so a broken source is noticed.
function checkPictures(lists) {
  const bar = config.minPictureShare ?? 0.6;
  const report = [];
  for (const [name, items] of lists) {
    if (!items?.length) continue;
    const share = items.filter((i) => i.image).length / items.length;
    report.push(`${name} ${Math.round(share * 100)}%`);
    if (share < bar) {
      const msg = `pictures: ${name} has pictures on ${Math.round(share * 100)}% of ${items.length} stories (want ${Math.round(bar * 100)}%+). Missing from: ${[...new Set(items.filter((i) => !i.image).map((i) => i.source))].slice(0, 6).join(", ")}`;
      errors.push(msg);
      console.log(`::warning title=News pictures::${msg}`);
    }
  }
  console.log("Picture coverage: " + report.join(", "));
  return report;
}

// ---------- Quote of the day ----------
// ZenQuotes first (attribution shown in the app); if it's unreachable, a quote from this
// list of public-domain sayings, chosen by the date so it changes once a day.
const QUOTES = [
  ["The secret of getting ahead is getting started.", "Mark Twain"],
  ["Well done is better than well said.", "Benjamin Franklin"],
  ["It always seems impossible until it's done.", "Nelson Mandela"],
  ["If there is no struggle, there is no progress.", "Frederick Douglass"],
  ["Do what you can, with what you have, where you are.", "Theodore Roosevelt"],
  ["Lost time is never found again.", "Benjamin Franklin"],
  ["Whatever you are, be a good one.", "Abraham Lincoln"],
  ["The best way out is always through.", "Robert Frost"],
  ["Great things are done by a series of small things brought together.", "Vincent van Gogh"],
  ["Knowing is not enough; we must apply.", "Johann Wolfgang von Goethe"],
  ["Act as if what you do makes a difference. It does.", "William James"],
  ["Nothing will work unless you do.", "Maya Angelou"],
  ["The way to get started is to quit talking and begin doing.", "Walt Disney"],
  ["Quality is not an act, it is a habit.", "Aristotle"],
  ["He who is not courageous enough to take risks will accomplish nothing in life.", "Muhammad Ali"],
  ["Energy and persistence conquer all things.", "Benjamin Franklin"],
  ["The harder the conflict, the more glorious the triumph.", "Thomas Paine"],
  ["Little by little, one travels far.", "J. R. R. Tolkien"],
  ["Opportunity is missed by most people because it is dressed in overalls and looks like work.", "Thomas Edison"],
  ["Keep your face to the sunshine and you cannot see a shadow.", "Helen Keller"],
  ["Believe you can and you're halfway there.", "Theodore Roosevelt"],
  ["The time is always right to do what is right.", "Martin Luther King Jr."],
  ["Either write something worth reading or do something worth writing.", "Benjamin Franklin"],
  ["What we think, we become.", "Buddha"],
  ["You miss 100% of the shots you don't take.", "Wayne Gretzky"],
  ["Start where you are. Use what you have. Do what you can.", "Arthur Ashe"],
  ["Make each day your masterpiece.", "John Wooden"],
  ["Hard work beats talent when talent doesn't work hard.", "Tim Notke"],
  ["The future depends on what you do today.", "Mahatma Gandhi"],
  ["Dream big and dare to fail.", "Norman Vaughan"],
  ["Courage is grace under pressure.", "Ernest Hemingway"],
];
async function buildQuote() {
  try {
    const [q] = JSON.parse(await get("https://zenquotes.io/api/today"));
    if (q?.q) return { text: q.q, author: q.a, source: "ZenQuotes" };
  } catch (e) { /* fall back below */ }
  const day = Math.floor(Date.now() / 864e5);
  const [text, author] = QUOTES[day % QUOTES.length];
  return { text, author, source: "" };
}

// ---------- Music previews (Apple's iTunes Search API) ----------
// Headlines usually read like: Artist Drops New Single "Song". Find the quoted title and the
// artist, look the song up, and keep it only if the artist name matches the headline.
async function addPreviews(items) {
  await Promise.all(items.map(async (item) => {
    const t = item.title.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
    const quoted = (t.match(/"([^"]{2,80})"/) || t.match(/'([^']{2,80})'/) || [])[1];
    const lead = t.split(/\s+(?:drops?|releases?|shares?|unveils?|returns?|debuts?|premieres?|delivers?|teams? up|links? up|taps|announces?|is back|gets?|and|&|feat\.?|ft\.?|x|with|on|reveals?|enlists?|recruits?|joins?)\b|[:,|–—-]\s/i)[0].trim();
    if (!lead || lead.length > 40) return;
    const term = quoted ? `${lead} ${quoted}` : lead;
    try {
      const d = JSON.parse(await get(`https://itunes.apple.com/search?media=music&entity=${quoted ? "song" : "album"}&limit=5&term=${encodeURIComponent(term)}`));
      const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const artistOk = (r) => norm(lead).includes(norm(r.artistName)) || norm(r.artistName).includes(norm(lead));
      // With a quoted title, the song or its album must match it too, so we don't play the wrong song.
      const titleOk = (r) => !quoted || [r.trackName, r.collectionName].some((n) => n && (norm(n).includes(norm(quoted)) || norm(quoted).includes(norm(n))));
      const hit = (d.results || []).find((r) => artistOk(r) && titleOk(r));
      if (!hit) return;
      item.preview = hit.previewUrl || "";
      item.art = (hit.artworkUrl100 || "").replace("100x100", "200x200");
      item.apple = hit.trackViewUrl || hit.collectionViewUrl || "";
      item.track = hit.trackName || hit.collectionName || "";
      item.artist = hit.artistName || "";
    } catch { /* a missing preview is fine */ }
  }));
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
// Stock index futures trade nearly around the clock, so they show where the market is heading when it's closed.
const futures = (await Promise.all((config.futures || []).map(async (e) => {
  const q = await quote(e.symbol);
  return q && { ...q, label: e.label || e.symbol, index: true };
}))).filter(Boolean);
const [sports, quoteOfDay, local] = await Promise.all([buildSports(), buildQuote(), buildLocal()]);
await addGameDetails(sports);
const localItems = Object.values(local).flat();
feedCounts.push(`local stories matched on Bing: ${await matchOnBing(localItems)}`);
const pageImages = await addPageImages([...sectionEntries.flatMap(([, s]) => s.items), ...localItems]);
// Local stories still without a picture get Bing's thumbnail of the story.
for (const i of localItems) { if (!i.image && i.thumb && (await imageWorks(i.thumb))) i.image = i.thumb; delete i.thumb; }
// Lead each place's list with its newest story that has a picture.
for (const list of Object.values(local)) { const k = list.findIndex((i) => i.image); if (k > 0) list.unshift(...list.splice(k, 1)); }
const pictureCoverage = checkPictures([...sectionEntries.map(([k, s]) => [k, s.items]), ...Object.entries(local).map(([k, v]) => ["local " + k, v])]);
if (sectionEntries.find(([k]) => k === "music")) await addPreviews(sectionEntries.find(([k]) => k === "music")[1].items);

const out = {
  generatedAt: new Date().toISOString(),
  stocks,
  bitcoin: btc,
  futures,
  sections: Object.fromEntries(sectionEntries),
  sports,
  local,
  pictureCoverage,
  quote: quoteOfDay,
  errors,
};
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "feed.json"), JSON.stringify(out));
console.log(`Wrote ${path.join(outDir, "feed.json")}: ${stocks.length} quotes, ` +
  sectionEntries.map(([k, s]) => `${k}=${s.items.length}`).join(" ") +
  ` pageImages=${pageImages} sports=${sports.length} quote=${quoteOfDay ? "yes" : "no"} previews=${(out.sections.music?.items || []).filter((i) => i.preview).length}`);
if (imageLog.length) console.log("Pictures:\n  " + imageLog.slice(0, 15).join("\n  "));
console.log("Fresh items per source:\n  " + feedCounts.join("\n  "));
if (errors.length) console.log("Problems:\n  " + errors.join("\n  "));
