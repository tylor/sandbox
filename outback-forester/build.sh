#!/bin/sh
# Bundles src with Three.js into app.js. Needs Node, and a network connection the first time. WORK=folder reuses downloaded packages.
set -e
here=$(cd "$(dirname "$0")" && pwd); work=${WORK:-$(mktemp -d)}; cd "$work"
[ -d node_modules/@fontsource-variable/overpass ] || npm install --silent --no-fund --no-audit three@0.188.0 esbuild @fontsource-variable/overpass
mkdir -p "$here/fonts"; cp node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2 "$here/fonts/overpass.woff2"; cp node_modules/@fontsource-variable/overpass/LICENSE "$here/fonts/LICENSE"
NODE_PATH="$work/node_modules" node_modules/.bin/esbuild "$here/src/main.js" --bundle --minify --format=esm --target=es2022 --legal-comments=eof --log-level=warning --outfile="$here/app.js"
NODE_PATH="$work/node_modules" node_modules/.bin/esbuild "$here/src/years.js" --bundle --minify --format=esm --target=es2022 --legal-comments=eof --log-level=warning --outfile="$here/years.js"
