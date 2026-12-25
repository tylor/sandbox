# Office planner and renders: handoff

A single-file web planner for the office (`index.html`) feeds a Blender pipeline that makes photographic stills.
Started in Codex (22–24 Dec 2026), continued in Claude Code on 24 Dec. Nothing since commit `a9f9764` is committed.

## Render a layout

```sh
./render.sh "Studio island" corner,meeting golden --draft   # preset, about 45 s
./render.sh my-layout.json hall,street evening              # your own layout, full quality
```

Your edited layouts live in your browser's storage, which scripts can't see. Use ••• → Export JSON, then pass that file.
Times: `day`, `golden`, `evening`. Views: left right side closet shelves nook desks seat corner hall entry meeting meetingback kitchen street door.
Useful extras: `--ev 0.5` (brighter), `--focus 2.5` (shallow depth of field, metres), `--chairs all`, `--sophie` (off by default), `--blend`, `--width 3000`.
Reuse a camera on any layout with `--cameras renders/cameras/desks.json --eye 1.15 --pitch -4` (one GLB, `--output` a folder).
Finished images: open `renders/gallery.html`; Tylor chose just two views, `boardroom` and `desks`, of the Reading nook preset. `renders/compare.html` holds the older Codex set.

## Files

| File | Purpose |
|---|---|
| `index.html` | Planner: 2D plan, 3D orbit, first person, JSON import/export, GLB export. Three.js is bundled at the end. |
| `furniture.mjs` | Redraws `furniture.webp`, the pictures under Add furniture. Run it after changing a furniture model |
| `export-scene.mjs` | Headless Chrome: layout + views to GLB and browser PNG |
| `render-office.py` | Blender Cycles: camera, Metal GPU, exposure metering, bloom. Several GLBs of one layout share one scene. |
| `realism.py` | Materials, sofas, plants, books, armchairs, street HDRI, sun, lamps |
| `street.py` | Main Street across from the office: buildings, trees, wires, parked cars |
| `lived_in.py` | Throw, coats, papers, cables, glasses and board sketches (`--tidy` skips them) |
| `sophie.py` | Sophie the Shiba Inu: strand fur, markings, collar, and where she stands in each view (`SPOTS`) |
| `flintan.py` | IKEA FLINTAN-style chair mesh |
| `fetch-assets.py` | Downloads CC0 Poly Haven scans and the CC-BY Shiba base mesh to `assets/` (ignored by git) |

## The space

Centimetres; origin is the main room's upper-left inner corner, x right, y down the plan. `extents(d)` in `index.html` derives the outer rooms.

- **Measured by Tylor:** main room 490 × 415, couch alcove 270 × 100, right alcove 60 deep, desks 120 × 70.
- **Read from Tylor's red/blue map, so approximate:** hallway 115 wide, running EAST from the right entry to the street door; kitchen 175 × 440 (cabinets over the sink, bikes, small couch against the end wall in front of the back door); bathroom above the sublet; the frontage along the hallway and boardroom. The sketch isn't to a single scale. Sizes are editable in settings.
- **Estimated from photos:** ceiling 270, window sill and head, bench, blinds, counter, closet.
- **Boardroom, from Tylor's photos:** 450 × 325 (`meetW`, lengthened 4.5 ft in total at Tylor's request). The table runs from the pass-through shelves to the window. The map draws the room the full 415 deep, but the photos put its south wall at the end of the pass-through, so the photos win. Change `meetD` in settings once it is measured.
- **TV wall, from photo:** shelves sit inside the wall thickness, only a 2 cm sill trim is proud; receiver niche and timber beam bench below.
- **Shopfront, from photos:** one undivided pane, white brick, street door recessed about 80 with a side window. Window and door lettering are drawn on canvas in `index.html`.
- **Hall end, from photos:** full-width oak panel, ampersand crest, plywood shelf, ponytail palm, wooden whale, dog bed, pet gate. The older hall photo (white pot, planter box, low desk partitions) is superseded.

## Decisions worth keeping

- One floor mesh ("Floor") runs under every room; no tile or brick anywhere; the porch is pavement concrete.
- First person walks everywhere, including out of the street door; the dog bed and gate do not collide.
- The planner stays light. Detail is swapped in only in Blender, by node name (`sofa`, `extra`, `seatA`, `plant`, `DeskChair-d1`) or by structure (books, small plants).
- Unnamed planner materials are classified by colour in `realism.finishes`. Name a material in the planner to control it exactly.
- Textures are projected from world position. Blender's box projection uses object normals and smears on the planner's stretched boxes.
- Tabs have addresses: `#2d-plan`, `#3d-view`, `#first-person`, `#render/walkthrough`, `#render/pictures`. Plain `#render` opens the walkthrough. Without one, the planner reopens the last tab.
- Two cards float on the right: the selected piece, shown only while something is selected, and Add furniture, opened from the header and closed once a piece is placed. The 2D plan always leaves room for them. ⌘-click (Ctrl elsewhere) selects a piece in 3D and first person, and `highlight` in `studio.js` tints it. Export plan is in the layout menu. Furniture sizes are edited in the selected card; the dialog holds only room measurements. `sizeKeys` maps one to the other.
- Kenton and Crystal's area meets the main room at x = 0. Tylor asked for the old 15 cm gap to go so the sideboard can sit against their desks.
- First person and Render share controls: tap the floor to walk (touch only), drag to look, Q raises, E lowers. The code is separate in each, so change both.
- Glass uses a two-sided Schlick term. The Fresnel node goes black on the back of a pane.
- Wall paint carries a baked glow for the browser; Blender must drop it or the light looks flat.
- Coplanar surfaces render black in Cycles. Never overlap two slabs in the same plane.
- `street.py` models the far side of Main Street from Tylor's Street View references. Do not paste Street View pixels into it. The office faces east, so `golden` is morning sun. Those buildings cast no shadow on purpose; the low sun would otherwise be blocked. The HDRI only lights the scene.

## Credits

"Shiba inu" by Poly by Google (poly.pizza/m/bKiASi6XMsR), CC-BY 3.0, reshaped and furred for Sophie. Keep this credit wherever the renders are published. Everything else fetched is CC0.

## Known limits

- Sophie is left out: Tylor found her uncanny. `--sophie` adds her, but her positions (`SPOTS`) are for the Studio island views.
- The blind is modelled mostly rolled up so the decals and room show.

- The kitchen and Kenton & Crystal's area (`subletW`-style setting, default 215 wide) have not been measured.
- The lounge armchairs render as black leather and oak, while the planner shows orange ones.
- The kitchen whiteboard writing and grocery bag are still simple shapes.
- In the browser, the sky is only drawn behind the far side of the street; above our own building it is plain white.
- On phones, the 2D plan's room labels are crowded.

## Ideas next

- Measure the kitchen, hallway, boardroom and ceiling.
- Render the shopfront again now that the neighbours are modelled. Their materials need the same care as the interior.

## First-person speed

Walking has to hold 60 fps at 3000 × 1768 (a Retina window). On an M1 Pro each frame takes 10–12 ms, down from 21–35 ms. Always measure at 2× pixel density: at 1× the lighting cost is hidden.

- The bundled Three.js has a small shader change, described above the bundle in `index.html`. It skips lamps that cannot reach a pixel. Reapply it if the bundle is replaced.
- `batch()` merges solid meshes by material and area on entering first person, which takes about 0.1 s. The originals stay for the overview, editing and exports. Anything that moves during a walk must be left out of it, as the street door is.

## Since the last final renders

The images in `renders/final` predate two fixes: the throw no longer lets the chair's top rim through, and the heater on the wall by the boardroom is gone. The next render will include both.

## Real-time walkthrough (`walkthrough/`)

The whole office with Blender's light baked in, for the browser. The planner's Render tab shows it in a frame. It must be served over http; `python3 -m http.server` works. It matches the `Reading nook` layout.

- `run.sh scene.blend work_dir` rebuilds `scene/` from a `.blend` saved by `render-office.py --blend`. It runs, in order: `visible.py` (what can be seen), `prepare.py` (merge, simplify, unwrap), `street-layers.py`, `bake.py`, `pack.py` and `colour-table.py`. Set `KEEP=1` to reuse the prepared scene and street. Run it alone: the steps depend on each other. It needs a few GB of free disk space.
- `src/main.js` is the viewer. `build.sh` bundles it with Three.js into `viewer.js`.
- All diffuse light is in the baked sheets. Reflections come from one probe captured at load. Main Street is two Cycles pictures projected onto simple shapes. Blender's AgX look is copied as a lookup table, so colours match.
- `zones.py` splits the office into rooms, and each room's floor, walls, furniture and lamps get their own sheets: 23 in all. `scene/walk.json` holds where someone can stand; `run.sh` says how to make it.
- Light sheets store the square root of the light and the viewer squares it. Without that, dark cloth sharing a sheet with a lamp broke into colour blocks. `pack.py` and `viewer.js` have to change together.
- `stamp.mjs` puts one version on every file address, and both build scripts end with it. Without it Safari paired a new viewer with an old cached room. Run it after changing anything in `scene/`.
- The layout and time of day are fixed. Any change needs a new bake.
- Baked numbers are saved as `.npy`. `Image.save()` added an sRGB curve to EXRs made in Blender, which washed out the whole room.

The boardroom board is a plain frameless whiteboard held by small dark clips, not glass.

## Layouts and furniture in the page

- Layouts 0 to 7 are the starting ones. Duplicates get ids from 100 in `s.mine`, each made `from` a starting layout, and new names for starting layouts sit in `s.names`. Edits stay in `s.edits[id]`.
- Exported files carry the starting layout's name in `layout` and a different name, if any, in `name`. Import replaces the layout with that name or adds a new one.
- `officePlannerAPI.choose(name)`, `.look(view)` and `.picture(key)` are for scripts. All 16 viewpoints still work there, though the page only offers Main Room and Boardroom.

## Camera, pictures and the render server

- First person has a Camera button on local addresses. It frames a shot (shape, lens, aperture, focus, height, tilt, upright walls, light, flash, movement, brightness, warmth, look, grain) and sends it to `../render-server`, which renders exactly that frame through `render-shot.py` and `render-office.py --shot`.
- Styles in the camera panel set several of those at once (`STYLES` in `studio.js`). `../render-server/camera_fx.py` adds the flash and the movement in Blender, and `grade.py` applies the look and grain to the finished file with the same colour matrix the page previews.
- 3D and first person have Day, Golden hour and Evening (`TIMES` in `index.html`), matching the three lights `render-office.py --time` knows. The GLB always leaves in daylight, because Blender adds its own light. The baked walkthrough has one light only.
- Finished pictures and `gallery.json` go in `renders/`. The Render tab has two halves: Walk through, and Pictures.
- `studio.js` is a copy of `../render-server/studio.js`. Edit it there, then run `../render-server/copy.sh`. It also holds the route finding used by double-click in first person and in the walkthrough, so rebuild `walkthrough/` after changing it.
- The view fills the window in 3D, first person and Render. F or Full screen hides the controls.
- The walkthrough remembers its spot in `localStorage` under `office.walkthrough.v1`.
