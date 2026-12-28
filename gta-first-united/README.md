# First United's Grand Gift Auto: Van City (prototype)

A GTA-style mission about delivering 200 pairs of clean socks to FIRST UNITED's Foot Care program at 320 East Hastings.

    npm install
    npm run dev      # http://localhost:5199
    npm run build    # writes index.html and assets/ here; commit them

Everyone plays with the same on-screen buttons (`source/src/touch.js`); on desktop the space bar presses the yellow one. Phones and tablets add a thumb stick and a lighter renderer. Force it on desktop with `?touch`; `?touch&hq` keeps the full renderer.

Edit only `source/`; the top-level `index.html` and `assets/` are build output. `dist/` is just a redirect for the old link.

- `source/src/data.js`: all dialogue, facts, floors and mission stops. `where: 'inferred'` marks room placements that need confirming with FIRST UNITED.
- `source/src/main.js`: player, van, camera, mission logic. `building.js`: model, doors, stairs, collision. `furnish.js`: furniture and signs. `city.js`, `shops.js` (plain shopfronts, roofs, awnings), `mirror.js` (wet-road reflections), `people.js`, `audio.js` (all synthesized), `ui.js`.
- `home.js` (suite 1111 + June's tour), `roof.js` (walkable roof), `life.js` (people and things in the rooms). `view.js` (the North Shore from the roof, placed from real bearings and distances, heights stretched about 1.9 times; the Lions / the Sisters are modelled in detail and exaggerated a little more). `weather.js` (rain, splashes, reflections; `WX` in `main.js` sets how wet each step is). `tools/export_home.py` turns level 11 of the IFC into `home.*` + `grid6.png`. June and the room activities are invented; confirm the suite details with Lu'ma Native Housing Society.
- `tools/geo_*.py` convert an IFC model (`IFC_PATH`) to cached meshes, `export_level.py` turns those into `source/public/assets/building.*` + collision grids, `make_textures.py` builds the brick weave (from drawing ASK-18-01) and house post cutouts.

Testing shortcuts: add `?debug` to the URL to open the free-fly camera with a panel of places to start from. `?debug=finale` (and so on) goes straight there, `?debug=finale&shot=5` to a line of the final scene; a small Debug button at the top has the same list. No title screen in any of them. They're listed in `source/src/jumps.js`.

## Pictures in Blender

Local only. With the dev server (`npx vite --port 5200`) and the render server (`node ../render-server/server.mjs`) both
running, open http://localhost:5200/?debug=fly and press C. The panel, lenses, looks and gallery are the office and home
planners' own (`../render-server/studio.js`). `source/src/shoot.js` packs up what's on screen, and
`source/tools/render-game.py` lights and renders it. Pictures land in `renders/`, which stays out of git.

Offline: the build writes `sw.js`, which saves the whole game on the device and checks for a new version each time it opens (only changed files are downloaded). `source/src/pwa.js` has the Home Screen steps and the "New version ready" button. The icon is `source/tools/icon.svg`; the launch screens come from `source/tools/launch.py`. None of it runs on the local dev server.
