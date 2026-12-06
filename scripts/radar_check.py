# Temporary: check NOAA WMS history frames and RainViewer zoom limits.
import json, io, urllib.request, datetime as dt, re
from PIL import Image
UA = {"User-Agent": "mydash-radar-check", "Origin": "https://jwimbush-cpu.github.io", "Referer": "https://jwimbush-cpu.github.io/mydash/"}
def get(url):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=40) as r: return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e: return e.code, dict(e.headers), e.read()
    except Exception as e: return 0, {}, str(e).encode()
def px(b):
    try:
        im = Image.open(io.BytesIO(b)).convert("RGBA"); return (im.size, sum(1 for p in im.getdata() if p[3] > 0))
    except Exception: return f"not image: {b[:150]!r}"
W = "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows"
s, h, b = get(W + "?service=wms&version=1.3.0&request=GetCapabilities")
times = re.search(r'<Dimension name="time"[^>]*>([^<]*)', b.decode()).group(1).split(",")
print("times available:", len(times), times[0], "->", times[-1])
# Eastern US in EPSG:3857, and a z7-sized box around Arlington VA
boxes = {"east": "-11000000,2800000,-7400000,6400000", "dc_z7": "-8766409.9,4383204.9,-8453323.8,4696291.0"}
for name, bbox in boxes.items():
    for t in [times[-1], times[-16], times[-31], times[-46], times[0]]:
        url = f"{W}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=conus_bref_qcd&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}&TIME={t}"
        s, h, b = get(url)
        print(name, t, s, h.get("Content-Type"), h.get("Access-Control-Allow-Origin"), px(b))
s, h, b = get("https://api.rainviewer.com/public/weather-maps.json")
d = json.loads(b); f = d["radar"]["past"][0]
for z, x, y in [(5, 9, 12), (7, 36, 49), (8, 73, 99), (10, 292, 391)]:
    s, h, b = get(f'{d["host"]}{f["path"]}/256/{z}/{x}/{y}/2/1_1.png')
    print("rainviewer z", z, s, px(b) if s == 200 else b[:120])
