# Outback / Forester

Two 2026 Subarus as 3D models, laid over each other.

The cars are free AI-made models by teenlin3 (CC BY 4.0, linked in `credits.html`). The downloads go in `models/`, which git ignores.

`tools/build-data.sh` turns them into `data/`:
- `prep.mjs` simplifies a download (`FRESH=1` to run it again) and turns it to our axes: x ahead of the front axle, y out to the left, z up from the road.
- `fit.py` stretches it to Subaru's length, width, height and wheelbase, keeping the wheels round.
- `nudge.py` moves it onto points measured in photos of the real car.
- `panes.py` finds the curve of each window, for clean reflections. `bend.py` works out how each car turns into the other. `pack.mjs` writes the file.
- The two `.webp` pictures per car are the models' own colour and bump pictures at half size. They only need making once.

The page:
- `src/cars.js` sizes, and outlines saying which parts are glass, plastic, lamps or paint. They're drawn on the model as it was before `nudge.py`.
- `src/model.js` loading and measuring. `src/look.js` paint and ink. `src/main.js` the page.
- `./build.sh` after any change. `node tools/check.mjs out 1300 800 "?mode=split" name` takes pictures.
