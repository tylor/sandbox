# Crops the downloaded photos to small 3:2 pictures and writes photos.js and credits.html. python photos.py photos.json folder
import html, json, sys
from pathlib import Path
from PIL import Image, ImageOps
here = Path(__file__).resolve().parent.parent; info = json.load(open(sys.argv[1])); out = {}; rows = []
for k, x in sorted(info.items()):
    f = Path(sys.argv[2]) / f"{k}.jpg"
    if not f.exists(): print("no photo", k); continue
    ImageOps.fit(Image.open(f).convert("RGB"), (330, 220), Image.LANCZOS, centering=(.5, .58)).save(here / "photos" / f"{k}.webp", quality=80)
    by = x["by"][:60] or "unknown"; out[k] = [x["page"], by]; url = x["url"].replace("http://", "https://"); lic = html.escape(x["lic"]); title = html.escape(x["t"][5:].rsplit(".", 1)[0])
    rows.append(f'<li><a href="{html.escape(x["page"])}">{title}</a><br>{html.escape(by)}, ' + (f'<a href="{html.escape(url)}">{lic}</a>' if url else lic) + "</li>")
(here / "photos.js").write_text("// Made by tools/photos.py: where each photo came from, and who took it.\nexport const PHOTOS = " + json.dumps(out, ensure_ascii=False, indent=0) + ";\n")
(here / "credits.html").write_text('<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Photo credits</title><link rel="stylesheet" href="style.css"><style>main{padding:1.5rem 1.1rem 3rem;max-width:46rem;margin:auto}ul{list-style:none;padding:0;margin-top:1rem}li{padding:.6rem 0;border-top:1px solid var(--grid)}h2{padding:0}</style></head><body><main><h2>Photo credits</h2><p>All from Wikimedia Commons, cropped and made smaller here. <a href="./">Back to the cars</a></p><ul>\n' + "\n".join(rows) + "\n</ul></main></body></html>\n")
print(len(out), "photos")
