# Grand Gift Auto: Van City (prototype)

A GTA-style mission about delivering 200 pairs of clean socks to FIRST UNITED's Foot Care program at 320 East Hastings.

    npm install
    npm run dev      # http://localhost:5199
    npm run build    # static site in dist/

Everyone plays with the same on-screen buttons (`src/touch.js`); on desktop the space bar presses the yellow one. Phones and tablets add a thumb stick and a lighter renderer. Force it on desktop with `?touch`; `?touch&hq` keeps the full renderer.

- `src/data.js`: all dialogue, facts, floors and mission stops. `where: 'inferred'` marks room placements that need confirming with FIRST UNITED.
- `src/main.js`: player, van, camera, mission logic. `building.js`: model, doors, stairs, collision. `furnish.js`: furniture and signs. `city.js`, `people.js`, `audio.js` (all synthesized), `ui.js`.
- `tools/geo_*.py` convert an IFC model (`IFC_PATH`) to cached meshes, `export_level.py` turns those into `public/assets/building.*` + collision grids, `make_textures.py` builds the brick weave (from drawing ASK-18-01) and house post cutouts.
