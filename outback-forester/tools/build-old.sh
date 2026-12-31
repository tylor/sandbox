#!/bin/sh
# Turns the two older scans into data/ for years.html. Run build-data.sh first: this needs its 2026 Outback.
# GLTF and PY as in build-data.sh, plus Pillow. FRESH=1 reads the downloads in models/ again. OUT=folder writes somewhere other than data/.
set -e
here=$(cd "$(dirname "$0")" && pwd); out=${OUT:-$here/../data}; cp "$here/pack-old.mjs" "$here/prep.mjs" "$GLTF/"; cd "$GLTF"
if [ -n "$FRESH" ]; then node prep.mjs "$here/../models/legacy-1993.glb" "$GLTF/l93" 1; node prep.mjs "$here/../models/outback-1999.glb" "$GLTF/o99" 1; fi
for c in l93 o99; do "$PY" -I "$here/old.py" "$GLTF" $c "$here/old.json"; done
"$PY" -I "$here/bend.py" "$GLTF" l93:o99 o99:l93 o99:o26 o26:o99
node pack-old.mjs "$GLTF" "$out" l93,,o99 o99,l93,o26   # each is car,the one before,the one after
cp l93-look.webp l93-cabin.webp o99-look.webp o99-cabin.webp "$out/"
