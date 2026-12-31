# Outback / Forester

How alike are two Subarus, and how did the Outback get here? Live at https://tylor.ca/sandbox/outback-forester/

- `index.html`: the 2026 Outback and Forester in 3D, laid over each other. Overlay, split, gaps, blend and apart.
- `years.html`: a 1993 Legacy wagon turns into a 1999 Legacy Outback, then the 2026 one.
- The wider family trees are in [`../car-family-tree`](../car-family-tree/).

## Changing a page

Edit `src/`, run `./build.sh`, then look at it:

    ./build.sh                                                        # WORK=folder keeps the downloaded packages between runs
    node tools/check.mjs out 1300 800 "?mode=split" name              # pictures from headless Chrome, into out/
    PAGE=years.html TOUCH=1 SCALE=2 node tools/check.mjs out 390 760 a "b=go(1)"    # the years page, as a phone
    SITE=https://tylor.ca/sandbox/outback-forester/ node tools/check.mjs out 1300 800 live

`app.js` and `years.js` are built files and are committed, because the site has no build step of its own.

- `src/cars.js`: sizes, and outlines saying which parts are glass, plastic, lamps or paint. The outlines are drawn on the model as it was before `nudge.py`.
- `src/model.js` loads and measures. `src/look.js` is paint and ink. `src/main.js` and `src/years.js` are the two pages.
- `src/panes.json` is made by `tools/panes.py`.

Everything is in metres: x ahead of the front axle, y out to the left, z up from the road.
Cars are called `o26`, `f26` (2026 Outback and Forester), `l93` (1993 Legacy wagon) and `o99` (1999 Outback).

## Making the cars again

Only needed to change a car's shape. The pages run from `data/`, which is committed.

The downloads aren't in git. Get them from Sketchfab (free, needs an account) as `.glb` and put them in `models/`:

| File | Model | Used for |
|---|---|---|
| `outback-2026.glb` | [Subaru Outback 2026, teenlin3](https://sketchfab.com/3d-models/subaru-outback-2026-7b8093edce4040bfb2753baa2b9c8e43) | `o26` |
| `forester-2025.glb` | [Subaru Forester 2025, teenlin3](https://sketchfab.com/3d-models/subaru-forester-2025-13a94d2ebdc349cea4c409b2a52296e8) | `f26` |
| `legacy-1993.glb` | [1993 Legacy wagon, Giz](https://sketchfab.com/3d-models/none-c43d42cc355f4042a6f88da977d28a63) | `l93` |
| `outback-1999.glb` | [1999 Legacy Outback, Spiicy](https://sketchfab.com/3d-models/none-37eddc596fa14edd8569962468f21dac) | `o99` |
| `outback-2014.glb` | [2014 Outback, Spiicy](https://sketchfab.com/3d-models/none-5997e878518a41a785d0ad461c0e6b81) | not used yet |
| `forester-scan.glb` | [scan of a real Forester](https://sketchfab.com/3d-models/3d-scanned-subaru-forester-2024-free-06b5afc7402e40b2b32203d053c32cb3) | only to check `f26` against |

Then:

    export GLTF=/some/work/folder PY=/some/venv/bin/python
    mkdir -p $GLTF && (cd $GLTF && npm init -y && npm install @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer)
    $PY -m pip install numpy scipy pillow
    FRESH=1 tools/build-data.sh     # the two 2026 cars
    FRESH=1 tools/build-old.sh      # the two older ones; needs the first script's Outback
    ./build.sh

Leave off `FRESH=1` to skip reading the downloads again. The colour pictures of the 2026 cars (`o26-look.webp`, `o26-bumps.webp` and the
Forester's) are the models' own at half size, made once by hand, so neither script makes them.

What each step does:

- `prep.mjs` simplifies a download and turns it to our axes.
- `fit.py` stretches a 2026 car to Subaru's length, width, height and wheelbase, keeping the wheels round.
- `nudge.py` moves it onto points measured in photos of the real car.
- `panes.py` finds the curve of each window, for clean reflections. `glass.mjs` hands it the window outlines.
- `old.py` makes a whole car from a phone scan. Glass and roofs come out as holes, so it keeps the sunny half of the body, mirrors it, rebuilds the cabin from the pillars that survived, and adds tyres, mirrors, roof rails and blank plates. The measurements for each car are in `old.json`, in the scan's own metres.
- `bend.py` works out where each point of one car goes to become another.
- `pack.mjs` and `pack-old.mjs` write `data/`.

## How far to trust it

- The 2026 cars are AI-made models. As downloaded they were badly off in places (windscreens up to 25 cm out, badges 8 to 10 cm high), which is why `nudge.py` exists. Expect a few centimetres of error, more in places. Check any new model against photos before believing a gap.
- The older cars are scans of real ones. Finished lengths are within 0.3 inches of the official figures, but the glass and roofs are rebuilt.
- In the morphs, half the points land within about 1 cm (1993 to 1999) or 2 cm (1999 to 2026). The worst tenth are off by 5 cm or so, which is the ghostly look half way.
- Known rough spots: wobbly trim edges on the older cars, a small dark notch by the Legacy's rear door, a little blue on the 1999 rear bumper.

## Adding another older car

1. Put the scan in `models/`, and run `prep.mjs` on it with ratio 1.
2. Add its measurements to `old.json`: axles, belt line, roof, windscreen, tail.
3. In `bend.py`, add its wheelbase and tyre size to `WB` and `R`, and its id wherever `l93` and `o99` are listed.
4. In `build-old.sh`, add it to each step, and change its neighbours' before and after cars.
5. In `src/years.js`, add it to `YEARS` and the list of cars that load. The page is written for exactly three stops (two morphs), so the slider and the morph code need changing too.

## Later

- The 2014 Outback, from the scan above. The other generations have no free scan, so they need another way.
- The Forester through the years. No scans of older ones yet.

Credits and licences are in `credits.html`. All the models shown are CC BY 4.0, so the credits have to stay.
