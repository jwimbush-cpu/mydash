// Temporary: can the browser (origin http://localhost:8080) read these APIs directly (CORS)?
const { chromium } = require("playwright");
const URLS = {
  espn_nfl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  espn_nba_teams: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams",
  itunes: "https://itunes.apple.com/search?term=SZA&entity=song&limit=1",
  zenquotes: "https://zenquotes.io/api/today",
  stooq_json: "https://stooq.com/q/l/?s=aapl.us&f=sd2t2ohlcp&h&e=json",
  stooq_csv: "https://stooq.com/q/l/?s=aapl.us&f=sd2t2ohlcp&h&e=csv",
  yahoo: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=5d&interval=1d",
  eia: "https://api.eia.gov/v2/petroleum/pri/gnd/data/?frequency=weekly&data[0]=value&facets[duoarea][]=R1Z&facets[product][]=EPMR&sort[0][column]=period&sort[0][direction]=desc&length=1",
  coingecko_eth: "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd",
  graph: "https://graph.microsoft.com/v1.0/me",
  gcal: "https://www.googleapis.com/calendar/v3/users/me/calendarList",
  gtasks: "https://tasks.googleapis.com/tasks/v1/users/@me/lists",
  msal_cdn: "https://alcdn.msauth.net/browser/2.39.0/js/msal-browser.min.js",
  gis: "https://accounts.google.com/gsi/client",
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto("http://localhost:8080/README.md");
  const out = await p.evaluate(async (URLS) => {
    const res = {};
    for (const [k, u] of Object.entries(URLS)) {
      try { const r = await fetch(u); const t = await r.text(); res[k] = `${r.status} ok-cors ${t.slice(0, 140).replace(/\s+/g, " ")}`; }
      catch (e) { res[k] = `BLOCKED ${e.message}`; }
    }
    return res;
  }, URLS);
  for (const [k, v] of Object.entries(out)) console.log("SRC", k.padEnd(16), v);
  await b.close();
})();
