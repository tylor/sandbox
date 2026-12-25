#!/bin/sh
# Bundle src/main.js with Three.js into viewer.js. Needs Node and a network connection.
set -e
cd "$(dirname "$0")"
here=$PWD
work=${WORK:-$(mktemp -d)}
cd "$work"
[ -d node_modules/three ] || npm install --silent --no-fund --no-audit three@0.188.0 esbuild
NODE_PATH="$work/node_modules" node_modules/.bin/esbuild "$here/src/main.js" --bundle --minify --format=esm --target=es2022 --legal-comments=eof --outfile="$here/viewer.js"
mkdir -p "$here/draco"
cp node_modules/three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.wasm "$here/draco/"
node "$here/stamp.mjs"
