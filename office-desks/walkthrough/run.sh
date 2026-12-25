#!/bin/bash
# scene/walk.json must match the layout: node ../export-scene.mjs --layout "Reading nook" --views "" --walk scene/walk.json
# Rebuild scene/ from a finished .blend saved by ../render-office.py --blend.
#   ./run.sh office.blend work_dir [light_px samples street_px street_samples]
set -e
cd "$(dirname "$0")"
blend=$1 work=$2 light=${3:-2048} samples=${4:-160} width=${5:-6144} street=${6:-160}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
set -o pipefail
step(){ "$blender" -b "$1" --python-exit-code 1 --python "$2" -- "${@:3}" 2>&1 | { grep --line-buffered -aE '^(GROUP|BAKED|PACKED|RANGE|FRONT|SEEN)|Error|^  File' || true; }; }
mkdir -p "$work" scene
[ -f "$work/seen.json" ] || step "$blend" visible.py "$work/seen.json"
[ -n "$KEEP" ] || step "$blend" prepare.py "$work/seen.json" "$work/prepared.blend"
[ -n "$KEEP" ] && [ -f "$work/street/street.json" ] || step "$blend" street-layers.py "$work/street" --samples "$street" --width "$width"
step "$work/prepared.blend" bake.py "$work/bakes" --samples "$samples" --light "$light"
step "$work/prepared.blend" pack.py "$work/bakes" "$work/street" scene
"$blender" -b "$blend" --python colour-table.py -- scene/lut.png > /dev/null 2>&1
./small.sh
node stamp.mjs
