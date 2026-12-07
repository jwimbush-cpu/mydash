// Temporary probe: local outlet feeds for the public default places (Arlington, VA and Tampa, FL).
const UA = "Mozilla/5.0 (compatible; mydash-feed-builder/1.0; personal dashboard)";
const feeds = [
  ["patch-rss", "https://patch.com/virginia/arlington/rss"],
  ["patch-feeds", "https://patch.com/feeds/aol/virginia/arlington"],
  ["patch-feeds2", "https://patch.com/feeds/virginia/arlington"],
  ["wusa9-local", "https://www.wusa9.com/feeds/syndication/rss/news/local"],
  ["wusa9-va", "https://www.wusa9.com/feeds/syndication/rss/news/local/virginia"],
  ["wusa9-news", "https://www.wusa9.com/feeds/syndication/rss/news"],
  ["hoodline-dc", "https://hoodline.com/rss/washington-dc.xml"],
  ["hoodline-dc2", "https://hoodline.com/washington-dc/rss"],
  ["hoodline-all", "https://hoodline.com/rss/all.xml"],
  ["hoodline-tampa", "https://hoodline.com/rss/tampa.xml"],
  ["patch-tampa", "https://patch.com/florida/southtampa/rss"],
  ["wtop-local", "https://wtop.com/local/feed/"],
  ["wtop-va", "https://wtop.com/virginia/feed/"],
  ["dcnewsnow", "https://www.dcnewsnow.com/feed/"],
  ["wfla", "https://www.wfla.com/feed/"],
  ["wtsp", "https://www.wtsp.com/feeds/syndication/rss/news/local"],
];
for (const [name, url] of feeds) {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000), redirect: "follow" });
    const t = await r.text();
    const items = t.match(/<item\b[\s\S]*?<\/item>/gi) || t.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
    const img = items.filter((b) => /media:content|media:thumbnail|enclosure[^>]+image|<img/i.test(b)).length;
    const arl = items.filter((b) => /Arlington/i.test(b)).length, tpa = items.filter((b) => /Tampa/i.test(b)).length;
    const title = (items[0]?.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").slice(0, 70);
    const date = items[0]?.match(/<pubDate>([^<]+)/i)?.[1] || "";
    console.log("PROBE", name, r.status, r.url.slice(0, 70), `items=${items.length} img=${img} arlington=${arl} tampa=${tpa} | ${date} | ${title}`);
  } catch (e) { console.log("PROBE", name, "ERR", e.message); }
}
