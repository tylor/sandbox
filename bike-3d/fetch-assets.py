"""Download the free (CC0) forest, rock and body files the scene is built from into assets/.

python3 fetch-assets.py      (skips files already there)
"""
import concurrent.futures as cf
import hashlib
import json
from pathlib import Path
import urllib.request

ROOT = Path(__file__).with_name("assets")
MODELS = {"namaqualand_boulder_02": "2k", "namaqualand_boulder_03": "2k", "namaqualand_boulder_04": "2k",
          "namaqualand_cliff_01": "2k", "rock_moss_set_01": "2k", "rock_moss_set_02": "2k",
          "fern_02": "2k", "moss_01": "2k", "shrub_02": "2k", "shrub_03": "2k", "shrub_04": "2k",
          "fir_sapling": "1k", "fir_sapling_medium": "1k", "fir_tree_01": "1k", "dead_tree_trunk": "2k",
          "dead_tree_trunk_02": "2k", "dry_branches_medium_01": "1k", "tree_stump_01": "2k",
          "periwinkle_plant": "1k", "root_cluster_01": "1k"}
TEXTURES = {n: "2k" for n in ("pine_bark", "bark_brown_02", "japanese_cedar_bark", "rock_boulder_dry",
                              "rock_2", "forrest_ground_01", "mud_forest", "forest_ground_04", "rock_face_03")}
MAPS = {"Diffuse": "diff", "Rough": "rough", "nor_gl": "nor", "Displacement": "disp"}
MH = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
BODY = ["3dobjs/base.obj", "rigs/default.mhskel", "rigs/default_weights.mhw",
        "targets/macrodetails/caucasian-male-young.target",
        "targets/macrodetails/universal-male-young-averagemuscle-averageweight.target"]


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"})
    with urllib.request.urlopen(request, timeout=300) as response:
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
    jobs = [(listing("misty_pines")["hdri"]["4k"]["hdr"], ROOT / "hdri" / "misty_pines.hdr")]
    for name, res in TEXTURES.items():
        files = listing(name)
        for key, short in MAPS.items():
            if key in files:
                jobs.append((files[key][res]["jpg"], ROOT / "textures" / f"{name}_{short}.jpg"))
    for name, res in MODELS.items():
        entry = listing(name)["blend"][res]["blend"]
        folder = ROOT / "models" / name
        jobs.append((entry, folder / f"{name}.blend"))
        jobs += [(item, inside(folder, rel)) for rel, item in entry["include"].items()]
    for rel in BODY:
        target = ROOT / "body" / Path(rel).name
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(get(MH + rel))
    with cf.ThreadPoolExecutor(8) as pool:
        total = sum(pool.map(save, jobs))
    (ROOT / "README.txt").write_text("Forest, rocks and sky from polyhaven.com; body from MakeHuman. All CC0.\n")
    print(f"{total/1e6:.0f} MB downloaded")


main()
