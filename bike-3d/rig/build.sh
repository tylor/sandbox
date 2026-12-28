#!/bin/sh
# Bundles rig/src with Three.js into rig/app.js, then lists every file for the offline copy in sw.js. Needs Node, and a network connection the first time.
set -e
here=$(cd "$(dirname "$0")" && pwd)
work=${WORK:-$(mktemp -d)}
cd "$work"
[ -d node_modules/@fontsource ] || npm install --silent --no-fund --no-audit three@0.188.0 esbuild @fontsource/barlow-semi-condensed
mkdir -p "$here/fonts"
for w in 500 700; do cp "node_modules/@fontsource/barlow-semi-condensed/files/barlow-semi-condensed-latin-$w-normal.woff2" "$here/fonts/barlow-$w.woff2"; done
cp node_modules/@fontsource/barlow-semi-condensed/LICENSE "$here/fonts/LICENSE"
NODE_PATH="$work/node_modules" node_modules/.bin/esbuild "$here/src/main.js" --bundle --minify --format=esm --target=es2022 --legal-comments=eof --log-level=warning --outfile="$here/app.js"
[ -f "$here/offline.mjs" ] && node "$here/offline.mjs" || true
