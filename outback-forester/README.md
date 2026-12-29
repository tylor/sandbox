# Outback / Forester

Two 2026 Subarus as 3D models, laid over each other. A draft.

- `src/cars.js` the numbers for each car: Subaru's sizes, and curves fitted to photos.
- `src/shell.js` turns those numbers into a body. Every car has the same grid of points, so any one can turn into any other.
- `src/model.js` wheels, rails, mirrors, and the measuring. `src/look.js` paint and ink. `src/main.js` the page.
- `tools/traces.mjs` lamps, windows and trim as outlines in metres, read off photos and tidied. `node tools/bake.mjs` lays them on the shells and writes `data/`. Run it after changing a shape or an outline.
- `tools/overlay.mjs` draws a shell over the photos it was fitted to. The photos and their camera positions aren't kept here.
- `./build.sh` after any change. `node tools/check.mjs out 1300 800 "?mode=split" name` takes pictures.

Photo credits are in `credits.html`.
