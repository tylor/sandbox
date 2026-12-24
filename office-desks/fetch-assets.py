"""Download the CC0 Poly Haven textures, HDRIs and models render-office.py uses.

python3 fetch-assets.py      (about 200 MB into assets/, skips existing files)
"""
import concurrent.futures as cf
import hashlib
import json
from pathlib import Path
import urllib.request

ROOT = Path(__file__).with_name("assets")
TEXTURES = {  # name: resolution
    "concrete_floor_painted": "4k", "worn_concrete_floor": "2k", "oak_veneer_01": "2k",
    "white_oak_veneer": "2k", "painted_plaster_wall": "2k", "fabric_leather_02": "2k",
    "concrete_pavement": "2k", "asphalt_02": "2k", "mixed_brick_wall": "2k", "wood_table_worn": "2k", "denim_fabric_04": "2k",
}
MAPS = {"Diffuse": "diff", "Rough": "rough"}
HDRIS = {"urban_street_01": "4k", "modern_evening_street": "2k"}
MODELS = ["modern_arm_chair_01", "potted_plant_01", "potted_plant_02", "potted_plant_04",
          "pachira_aquatica_01", "cardboard_box_01", "decorative_book_set_01",
          "desk_lamp_arm_01", "dutch_ship_medium"]

# Sophie's body: "Shiba inu" by Poly by Google, CC-BY 3.0, poly.pizza/m/bKiASi6XMsR
SHIBA = "https://static.poly.pizza/865318e2-22db-4632-a1e3-8e014afa8ada.glb"


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def save(job):
    entry, target = job
    if target.exists() and target.stat().st_size == entry["size"]:
        return 0
    data = get(entry["url"])
    if hashlib.md5(data).hexdigest() != entry["md5"]:
        raise ValueError(f"Checksum mismatch: {target.name}")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return len(data)


def inside(folder, relative):
    path = (folder / relative).resolve()
    if not path.is_relative_to(folder.resolve()):
        raise ValueError(f"Unexpected path {relative}")
    return path


def listing(name):
    return json.loads(get("https://api.polyhaven.com/files/" + name))


def main():
    jobs = []
    for name, res in TEXTURES.items():
        files = listing(name)
        for key, short in MAPS.items():
            if key in files:
                jobs.append((files[key][res]["jpg"], ROOT / "textures" / f"{name}_{short}.jpg"))
            else:
                print("No", key, "for", name)
    for name, res in HDRIS.items():
        jobs.append((listing(name)["hdri"][res]["hdr"], ROOT / "hdri" / f"{name}.hdr"))
    for name in MODELS:
        files = listing(name)
        kind = "gltf" if "gltf" in files else "blend"  # the book set is .blend only
        entry = files[kind]["2k" if kind == "gltf" else "1k"][kind]
        folder = ROOT / "models" / name
        jobs.append((entry, folder / f"{name}.{kind}"))
        jobs += [(item, inside(folder, rel)) for rel, item in entry["include"].items()]
    shiba = ROOT / "models" / "shiba" / "shiba.glb"
    if not shiba.exists():
        shiba.parent.mkdir(parents=True, exist_ok=True)
        shiba.write_bytes(get(SHIBA))
    with cf.ThreadPoolExecutor(6) as pool:
        total = sum(pool.map(save, jobs))
    (ROOT / "README.txt").write_text("Textures, HDRIs and models from polyhaven.com, licensed CC0.\n"
                                     "Shiba inu by Poly by Google (poly.pizza/m/bKiASi6XMsR), CC-BY 3.0.\n"
                                     "Recreate with: python3 fetch-assets.py\n")
    print(f"{len(jobs)} files, {total/1e6:.0f} MB downloaded")


main()
