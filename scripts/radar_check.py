# Temporary: fetch radar tiles for each frame and count colored pixels.
import json, io, time, urllib.request, datetime as dt
from PIL import Image
UA = {"User-Agent": "mydash-radar-check", "Origin": "https://jwimbush-cpu.github.io", "Referer": "https://jwimbush-cpu.github.io/mydash/"}
def get(url):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()
    except Exception as e:
        return 0, {}, str(e).encode()
def px(b):
    try:
        im = Image.open(io.BytesIO(b)).convert("RGBA")
        return sum(1 for p in im.getdata() if p[3] > 0)
    except Exception as e:
        return f"not an image: {b[:80]!r}"
TILES = [(4, 4, 6), (4, 3, 6), (4, 3, 5), (4, 4, 5), (4, 2, 6)]  # z,x,y across the CONUS
def total(fmt):
    out = []
    for z, x, y in TILES:
        s, h, b = get(fmt.format(z=z, x=x, y=y))
        out.append((s, px(b) if s == 200 else b[:60]))
    return out
s, h, b = get("https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json")
print("n0q_0.json:", s, b[:300])
valid = json.loads(b)["meta"]["valid"]
latest = dt.datetime.strptime(valid[:16], "%Y-%m-%dT%H:%M").replace(tzinfo=dt.timezone.utc)
latest -= dt.timedelta(minutes=latest.minute % 5)
print("latest:", latest)
print("\n== live + minutes-ago layers (old approach)")
for m in [0, 5, 10, 15, 30, 50]:
    name = "nexrad-n0q-900913" + (f"-m{m:02d}m" if m else "")
    print(name, total("https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/" + name + "/{z}/{x}/{y}.png"))
print("\n== fixed timestamp layers, /c/ and /cache/ (current approach)")
for m in [5, 10, 15, 30, 50]:
    ts = (latest - dt.timedelta(minutes=m)).strftime("%Y%m%d%H%M")
    for ep in ["c", "cache"]:
        print(ep, ts, total(f"https://mesonet.agron.iastate.edu/{ep}/tile.py/1.0.0/ridge::USCOMP-N0Q-{ts}" + "/{z}/{x}/{y}.png"))
print("\n== RainViewer")
s, h, b = get("https://api.rainviewer.com/public/weather-maps.json")
print("maps json:", s, b[:400])
try:
    d = json.loads(b)
    for f in (d.get("radar", {}).get("past") or [])[::3]:
        print(f["time"], total(d["host"] + f["path"] + "/256/{z}/{x}/{y}/2/1_1.png"))
except Exception as e:
    print("rainviewer parse", e)
print("\n== NOAA opengeo WMS (conus_bref_qcd)")
s, h, b = get("https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=wms&version=1.3.0&request=GetCapabilities")
print("caps:", s, "CORS:", h.get("Access-Control-Allow-Origin"))
txt = b.decode("utf8", "ignore")
i = txt.find("<Dimension")
print("dimension:", txt[i:i+400])
