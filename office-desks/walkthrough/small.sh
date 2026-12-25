#!/bin/bash
# Phone copies of the sheets in scene/. Shrinking them on the phone itself needs more memory than it has.
#   ./small.sh [scene_dir]
set -e
cd "$(dirname "$0")/${1:-scene}"
rm -f small-*.webp
for f in *.webp; do
  w=$(webpinfo "$f" | awk '/Canvas size|Width:/{for(i=1;i<=NF;i++)if($i+0>0){print $i+0;exit}}')
  case $f in *-rough.webp) n=256;; street-*) n=2048;; *) n=$((w>1024?w/2:w));; esac
  echo "$f $n"
done | xargs -P 4 -n 2 sh -c 'cwebp -quiet -m 6 -q 88 -sns 0 -sharp_yuv -resize "$1" 0 "$0" -o "small-$0"'
