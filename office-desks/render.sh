#!/bin/zsh
# Planner to photo in one step.
#   ./render.sh "Studio island" corner,meeting golden [--draft]
#   ./render.sh my-layout.json hall,street evening
# Views: left right side closet shelves nook desks seat corner hall entry meeting meetingback kitchen street
set -e
cd "${0:A:h}"
[[ $# -ge 2 ]] || { sed -n 2,5p "$0"; exit 1; }
layout=$1 views=$2 when=${3:-day}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
[[ -d assets/hdri ]] || python3 fetch-assets.py
if [[ $layout == *.json ]]; then source=(--json $layout); else source=(--layout $layout); fi
out=renders/$(date +%Y%m%d-%H%M%S)
node export-scene.mjs $source --views $views --out $out
$blender -b --factory-startup --python-exit-code 1 --python render-office.py -- $out/*.glb --time $when "${@:4}"
open $out
