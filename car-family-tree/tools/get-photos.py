# Downloads the photos named in photos.txt (car id|Commons file) and who took them. python get-photos.py folder [id ...]
# Then: python photos.py folder/photos.json folder. Commons turns away bursts, so this asks about 50 at a time and pauses between downloads.
import json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
here = Path(__file__).resolve().parent; out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); ids = sys.argv[2:]
want = dict(l.split("|", 1) for l in (here / "photos.txt").read_text().splitlines() if l); info = {}
if ids: want = {k: want[k] for k in ids}
def get(url, data=None):
    for _ in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(url, data, {"User-Agent": "car-lineage-research/1.0"}), timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500: raise
            time.sleep(min(int(e.headers.get("Retry-After") or 15), 60) + 1)
    sys.exit("Commons is still saying no. Try again later.")
def text(m, k): return re.sub(r"\s+", " ", re.sub("<[^>]+>", "", m.get(k, {}).get("value", ""))).strip()
keys = list(want)
for i in range(0, len(keys), 50):
    part = {want[k]: k for k in keys[i:i + 50]}
    q = dict(action="query", format="json", prop="imageinfo", iiprop="url|extmetadata", iiurlwidth=330, iiextmetadatafilter="LicenseShortName|Artist|LicenseUrl", titles="|".join(part))
    r = json.loads(get("https://commons.wikimedia.org/w/api.php", urllib.parse.urlencode(q).encode()))["query"]; was = {n["to"]: n["from"] for n in r.get("normalized", [])}
    for p in r["pages"].values():
        if "imageinfo" not in p: print("not on Commons:", p["title"]); continue
        j = p["imageinfo"][0]; m = j["extmetadata"]
        info[part[was.get(p["title"], p["title"])]] = dict(t=p["title"], u=j["thumburl"], page=j["descriptionurl"], lic=text(m, "LicenseShortName"), url=text(m, "LicenseUrl"), by=text(m, "Artist"))
    time.sleep(2)
for k, x in info.items():
    f = out / f"{k}.jpg"
    if not f.exists(): f.write_bytes(get(x["u"])); time.sleep(.6)
(out / "photos.json").write_text(json.dumps(info, ensure_ascii=False, indent=0)); print(len(info), "photos")
