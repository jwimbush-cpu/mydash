# MyDash

A personal daily dashboard that installs as an app on Windows and Android. It shows:

- **Weather** for a chosen city (default Arlington, VA): current conditions, wind and gusts, 24-hour and 7-day forecast, and National Weather Service alerts.
- **Commute and traffic**: drive estimate, a live Waze traffic map, and one-tap Google Maps (live-traffic arrival time, or Metro and bus) and Waze directions between two addresses you set in Settings. The addresses stay on your device.
- **Radar and wind maps** (on the Weather page): animated radar for the U.S. over the last hour (NOAA MRMS) and a live wind map (Windy).
- **Markets**: the S&P 500 and Dow Jones indexes, VTI and QQQ with one-month sparklines, plus bitcoin.
- **Morning brief** at the top of Home: weather, markets, commute, your next game, top headline and a quote of the day.
- **Sports** scores for the teams you pick, a **watchlist** of your own stocks and crypto, and **gas prices** (EIA weekly averages and GasBuddy station links).
- **Alerts**: notifications for National Weather Service alerts and big moves in VTI, the S&P 500, the Dow or bitcoin.
- **News**: market, tech, world and U.S. headlines.

The app opens on **Home**, an all-in-one view of every section. Each section is also its own page (tap the tabs or swipe on a phone), with an animated background themed to the page.
- **New R&B and hip-hop releases** from music news sites, with 30-second previews and Spotify and Apple Music links.
- **New single-family homes under $450k** in Tampa, FL (changeable in Settings, separate from the weather city): one-tap searches on Realtor.com, Zillow and Redfin. You can paste your own Redfin saved-search link in Settings (stored only on your device).

Everything is free and needs no accounts or API keys.

## How it works

It's a plain web app (HTML, CSS and JavaScript, no build step) that's also a Progressive Web App, so it can be installed like a normal app.

| Data | Where it comes from | How fresh |
| --- | --- | --- |
| Weather, wind | [Open-Meteo](https://open-meteo.com) (NOAA and other national models), fetched by the app | Every 15 minutes while open |
| Weather alerts | [api.weather.gov](https://www.weather.gov/documentation/services-web-api) | Every 15 minutes |
| Radar | NOAA's quality-controlled MRMS mosaic via [opengeo.ncep.noaa.gov](https://opengeo.ncep.noaa.gov/geoserver/web/) | Checked every 15 minutes |
| Wind map | [Windy](https://www.windy.com) embed | Live |
| Bitcoin | [CoinGecko](https://www.coingecko.com/en/api) | Every 15 minutes |
| Stocks | Yahoo Finance (Stooq as a backup), fetched by the GitHub Action | Every 30 minutes |
| News and music | RSS feeds listed in [`config/sources.json`](config/sources.json), fetched by the GitHub Action | Every 30 minutes |

News sites block browsers from reading their feeds directly, so a scheduled GitHub Action (`.github/workflows/deploy.yml`) runs `scripts/build-data.mjs` every 30 minutes. It writes `data/feed.json` and publishes the site to GitHub Pages.

Stock prices update every minute while the market is open, straight from CNBC's public quote feed (no key needed). A free [Finnhub](https://finnhub.io) API key in Settings is an optional backup. It's stored only on that device.

## Setup

1. Merge this code into `main`.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. (GitHub Pages on a private repository needs a paid GitHub plan. On a public repository it's free.)
3. Open **Actions → Update data and publish → Run workflow** once. The site URL appears on the run.

## Install the app

- **Windows**: open the site in Edge or Chrome and choose **Install MyDash** (the install icon in the address bar, or the app's **Install app** button).
- **Android**: open the site in Chrome, tap the menu, then **Install app** (or **Add to Home screen**).

The app keeps the last data it loaded, so it still opens without a connection.

## Customize

- **Weather city, units, home search area and price limit**: the app's **Settings** button. Saved on each device.
- **Stocks and news sources**: edit [`config/sources.json`](config/sources.json).

## Run it locally

```sh
node scripts/build-data.mjs data   # fetch headlines and prices into data/feed.json
npx serve .                        # then open http://localhost:3000
```

## Files

- `index.html`, `styles.css`, `app.js`: the app
- `sw.js`, `manifest.webmanifest`, `icons/`: what makes it installable and work offline
- `scripts/build-data.mjs`: fetches stock prices and headlines (Node 20+, no dependencies)
- `config/sources.json`: stock symbols and news feeds
- `vendor/leaflet/`: map library ([Leaflet](https://leafletjs.com), BSD-2-Clause)

## Privacy

The code is public, so nothing personal is stored in it. Your teams, watchlist, commute addresses, saved searches, API keys and calendar sign-ins are kept in the app's storage on each device and are sent only to the service they're for.
