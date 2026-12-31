# Body English, and a rainy rock roll

Two things made from one 3D rider and Knolly Chilcotin 170:

- **Body English** (`index.html`): move the rider and bike into any position, live. The fork, rear linkage, shock, steering, seat post,
  chain and hoses all follow. Installs to a Home Screen and works offline. See "The live rig" below.
- **The still picture** (`viewer/`): rolling down wet granite in a foggy North Shore forest. Path-traced in
Blender 4.1, with a browser viewer that swings 16 degrees round the bike, 7 up and down, and zooms from the whole scene to the helmet. The moment is frozen: rain and mist hang still.

Live at https://tylor.ca/sandbox/bike-3d/ (Body English) and https://tylor.ca/sandbox/bike-3d/viewer/ (the still). Ideas for later are in `TODO.md`.

## Choices to keep

- The moment is frozen, so the rain hangs still too.
- The scene is mirrored from the photo it's based on, so the green brakes, pump and nsmba sticker face the camera.
- The rider is a generic figure, not a likeness. Stance and size were measured from photos; guessing looked wrong every time.
- Clothes hang like stiff technical fabric. Everything has a bit of trail grit. No Spank logo on the rims.
- The reference photos are personal and this repo is public, so they stay out of git.
- Try a draft before a long render: a full set takes about 3 hours.

## What's where

- `bike/`: the bike on its own, for this and later scenes. `bike.py` builds it and saves `knolly.blend` (full paint,
  foil and rain) and `knolly.glb` (shape and plain colours). `rig.pose(fork, rear, steer, crank, pedals, post, wheels)`
  moves the real linkage. `make-decals.py` cuts the logos from the photos. `studio.py` takes studio pictures.
- `rider/`: a free MakeHuman body, posed from where the grips and pedals are, then dressed by a cloth simulation
  (kept in `cache/`, redone when the pose changes). To do both
  garments at once, about 2 minutes: `sew.py -- jacket` and `sew.py -- pants`, each in its own Blender. `helmet.py` shapes the
  Troy Lee Stage helmet from outlines traced off product photos, and `make-paint.py` lays the real graphics on it.
- `scene.py`: the numbers that set the pose of bike and rider. `forest.py`: rock, moss, logs, trees and shrubs. The rock is
  shaped to touch both tyres, so it follows if the bike's pose changes.
- `fetch-assets.py` downloads the free forest files (about 700 MB) into `assets/`.

## Making pictures

    B=/Applications/Blender.app/Contents/MacOS/Blender
    PY=/Applications/Blender.app/Contents/Resources/4.1/python/bin/python3.11
    $B -b --factory-startup --python build.py                                     # scene, 20 s
    $B -b work/scene.blend --python shot.py -- work/out 1600 200 0,0              # one view
    $PY develop.py work/out/0_0.exr picture.png                                   # fog, glow, grading
    $B -b work/scene.blend --python shot.py -- work/draft 1200 20 0,1.5 -2,1.5 ... # a full grid: sides -8 to 8 by 2, ups -2, 1.5 and 5
    $PY pack.py work/draft viewer/scene                                           # into the viewer
    FINAL=1 $B -b work/scene.blend --python shot.py -- work/final 2048 32 0,1.5 ... # full quality, same grid; pack work/final the same way

Fog, darkness and the deep greens are set in `develop.py`, not in Blender, so they can change without rendering again. The mood is matched
to real rainy photos of the same trails. Bike and rider have their own soft lights ("hero" in `build.py`) so they stay readable.

Stem height: `STACK` in `bike/bike.py`, in metres. It moves the grips, so sew the clothes again after changing it. Rider height: `HEIGHT` in `rider/rider.py`.
Hands: `grasp()` in `rider/rider.py` closes each finger on the grip and the brake lever. Dirt: `GRIT` in `bike/paint.py`; needles and crumbs: `debris()` in `bike/bike.py`.
Tyre flat spots: `SQUASH` in `bike/bike.py` and `GROUND` (rock slope under each tyre) in `scene.py`; `forest.py` lays the rock to match both.
`references/fox-logo.png` is Fox's own mark; `bike/make-decals.py` cuts the decal from it.
With `FINAL=1` each view also gets a second picture of just the bike and rider at twice the sharpness (`.near`), which the viewer loads as
needed, and a distance pass for cleaner fog. Views already finished are skipped, so a stopped run can be continued. All 27 took 3 hours (December 2026).
The viewer draws softer while moving and at full sharpness once still, so judge speed with `check.mjs name=zoom=1.24` (it sways), not a still view.
`SCALE=2` checks at Retina size.
`node viewer/check.mjs outdir 900 1125 name=side=0` takes pictures of the viewer. Its address takes `?side=-8..8`, `up=-2..5`,
`go=all|rider|helmet|bike|front|back` and `rain=0` (hides the rain), and `x`, `z`, `zoom` (any spot; zoom goes to 5).

Not in git: `references/`, `assets/`, `work/` and `rider/cache/`.

The full pictures (240 MB, `viewer/scene`) stay on the computer that made them. `python3 viewer/lighten.py` makes the lighter set the website uses
(`viewer/web`); add `?web` to see that one locally. Also not in git: `references/`, `assets/`, the clothes cache, `rider/helmet.npz` and the saved bike models.

## The live rig

- `rig/export.py` packs the bike, rider and plants into `rig/*.bin` (Blender; the three can run at once). `rig/pictures.py` makes the textures, `rig/icon.py` the icon and launch pictures.
- `rig/build.sh` bundles `rig/src` with Three.js into `rig/app.js` and lists every file in `sw.js` for offline. **Run it after any change**, even to CSS, or people keep the old version.
- `src/linkage.js` solves the real pivots (the same sums as `Rig.pose` in `bike/bike.py`; 170 mm of travel is 66 mm at the shock). `src/body.js` is the rider: hands and feet are fixed
  first, then hips, back, shoulders and knees move by the least that lets the limbs reach and keeps them out of the bike (`src/solid.js`: legs stay on their own side and can only cross over the top tube or seat) and the arms out of the rider's own body (they go round the front or out to the side, never behind the back). `src/poses.js` holds the starting positions. `src/look.js` is paint, cloth, mud and rain beads; `src/world.js` the forest.
- Any number can go in the address: `?pose=8`, `?steer=20&lean=-30`, `&view=90,10,1` (degrees round, degrees up, closeness), `&bare` for no controls.
- `node rig/check.mjs outdir 1512 860 '?pose=3' name drag:hips:-60:30 offline` opens it in headless Chrome, takes pictures, drags spots and tries it offline.
