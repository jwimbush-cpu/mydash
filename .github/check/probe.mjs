// Try candidate feeds for Tampa-area real estate news.
const UA = "Mozilla/5.0 (compatible; mydash-feed-builder/1.0; personal dashboard)";
const urls = [
  "https://www.tampabay.com/arc/outboundfeeds/rss/?outputType=xml",
  "https://www.tampabay.com/arc/outboundfeeds/rss/category/news/business/?outputType=xml",
  "https://www.tampabay.com/arc/outboundfeeds/rss/category/news/real-estate/",
  "https://www.businessobserverfl.com/rss/",
  "https://www.businessobserverfl.com/feed/",
  "https://www.floridarealtors.org/rss.xml",
  "https://www.floridarealtors.org/news-media/news-articles/rss.xml",
  "https://www.wfla.com/feed/",
  "https://www.fox13news.com/rss/category/news",
  "https://www.baynews9.com/services/contentfeed.fl%7Ctampa%7Cnews.landing.rss",
  "https://www.abcactionnews.com/news/local-news.rss",
  "https://stpetecatalyst.com/feed/",
  "https://www.tampabay.com/feed/",
  "https://therealdeal.com/miami/feed/",
  "https://therealdeal.com/feed/",
  "https://news.google.com/rss/search?q=Tampa+(housing+OR+%22real+estate%22+OR+%22home+prices%22)+when:7d&hl=en-US&gl=US&ceid=US:en",
];
const re = /(real estate|housing|home price|homes?\b|mortgage|condo|apartment|rent|develop|realtor|property)/i;
for (const u of urls) {
  try {
    const r = await fetch(u, { headers: { "user-agent": UA, accept: "*/*" }, signal: AbortSignal.timeout(15000), redirect: "follow" });
    const t = await r.text();
    const items = t.match(/<item\b[\s\S]*?<\/item>/gi) || t.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
    const titles = items.map((b) => (b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").map((x) => x.replace(/<!\[CDATA\[|\]\]>/g, "").trim());
    const hits = titles.filter((x) => re.test(x));
    const imgs = items.filter((b) => /media:content|media:thumbnail|enclosure[^>]+image|<img/i.test(b)).length;
    console.log("PROBE", r.status, items.length, "re=" + hits.length, "img=" + imgs, u, "|", hits.slice(0, 2).join(" / ").slice(0, 160));
  } catch (e) { console.log("PROBE ERR", u, e.message); }
}
