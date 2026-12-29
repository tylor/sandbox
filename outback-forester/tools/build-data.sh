#!/bin/sh
# Turns the downloaded models into data/. GLTF=folder with gltf-transform and meshoptimizer installed, PY=python with numpy and scipy.
set -e
here=$(cd "$(dirname "$0")" && pwd); cp "$here/pack.mjs" "$here/prep.mjs" "$GLTF/"
if [ -n "$FRESH" ]; then (cd "$GLTF"; node prep.mjs "$here/../models/outback-2026.glb" "$GLTF/o26" .17 & node prep.mjs "$here/../models/forester-2025.glb" "$GLTF/f26" .17 & wait); fi
"$PY" -I "$here/fit.py" "$GLTF"; "$PY" -I "$here/nudge.py" "$GLTF"; node "$here/glass.mjs" "$GLTF/glass.json"; "$PY" -I "$here/panes.py" "$GLTF" "$here/../src/panes.json"; "$PY" -I "$here/bend.py" "$GLTF"; cd "$GLTF"; node pack.mjs "$GLTF" "$here/../data"
