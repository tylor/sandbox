# Loose Ends

A yarn-unravelling puzzle. Live at https://tylor.ca/sandbox/loose-ends/, where it installs to an iPhone Home Screen and works offline.

This folder is the whole project: source, tests, fonts, icons and notes. The published game is the folder above, built from here. It needs Node,
and there is nothing to install. "Loose Ends" is a working title.

## How it plays
- Tap a bobbin and it winds in yarn of its colour. Clear the picture before the seven slots jam.
- **Which bobbins can be taken:** the top row, anything touching an empty space, and anything that was free once before.
- **Where yarn comes from:** each bobbin takes from the tallest column with its colour at the lower end, leftmost on a tie.
- **Winding is slow on purpose:** 11 stitches a second. A slot stays taken until its bobbin is really full.
- **Obstacles:** frozen (counts down), boxes (push out more bobbins; the colour shown is the next one out), wrapped (hidden), tied pairs.
- **Help, per level:** 3 undos, 1 extra slot, 1 "take any". Restart asks first once a move has been made.
- **Turn:** once per level from level 6, rotate the picture a quarter turn.

## Modes
- **Levels:** endless, and every one is built from a winning route that is replayed before you see it.
- **Today's picture:** one a day.
- **The scarf:** endless, scored by length. Today's is the same all day; New scarf is random.
- **Your photo (experimental):** the photo never leaves the phone. Only the stitches, colours and board are saved.

## Settings
Difficulty (follows you, or fixed), Appearance (auto, light, dark), Sound, Marks (shapes for telling colours apart),
Stitches (knitted, plain), Columns (falling, hanging).

## Why it is the way it is
- **Slow, dense and tight.** Version 1 was too easy, too quick and too plain. Version 2 was tuned against a recording of Yarn Connect.
- **The tallest-column rule** was spotted by Tylor, and fitted 95% of the stitches tracked in that recording.
- **Biggest possible picture,** with square bottom corners so every stitch shows. The rarely used buttons sit behind the wrench.
- **Softer look:** a painted sewing tin, not brutalist grey.
- **Hanging columns only change the drawing.** A turn still uses the fallen picture, because the winning route of some levels depends on it.

## Files (`game/`)

| File | Job |
|---|---|
| `engine.js` | The rules. No drawing, no timing, no chance |
| `sim.js` | Walks the picture to the engine's answer at winding speed |
| `view.js`, `spool.js`, `paint.js`, `theme.js` | Drawing: picture, bobbins, colours, day and night |
| `main.js` | Screens, buttons, sound, saving |
| `picture.js` | Turns the art rules into a grid of stitches |
| `levels.js` | Finds a winning order and lays out the board; test bots measure how hard it is |
| `heat.js` | Difficulty that follows the player |
| `scarf.js` | The endless scarf |
| `photo.js`, `photo-stitch.js` | Your photo |
| `make.js`, `worker.js` | Makes levels in the background |
| `store.js` | What is remembered between visits |
| `build-site.mjs`, `site/` | Builds the public offline copy |

`js/patterns.js` draws the patchwork pictures from the art rules in [docs/STYLE-RULES.md](docs/STYLE-RULES.md); `js/save.js` saves files.
Both began as copies from the box project (`metal-boxes`). Each project now has its own, so a change in one
doesn't reach the other. Changing `patterns.js` changes the levels: raise `GEN` too.

## Rules not to break
- **Never edit the files in the folder above by hand.** Change the source here and rebuild.
- **The header** stays `position: sticky; top: 0` with a solid background, and the notch space as padding inside its height. Otherwise iOS blurs it under the clock.
- **`GEN` in `store.js`** goes up when pictures or the level search change. That discards half-played boards, but keeps levels reached and settings.
- **The engine decides, the drawing follows.** How fast someone taps must never let the drawing and the rules disagree.

## Working on it

```
npm start        # then open http://localhost:8000/game/
npm test         # about 80 seconds
npm run build    # writes the public copy into the folder above
```

One test is skipped unless you are publishing.

## Publishing

The published game is the folder above this one, in the public `sandbox` repo. From here:

```
npm test
npm run build
CHECK_SITE=1 node --test test/build-site.test.mjs
cd ../..
git add loose-ends
git commit -m "Loose Ends: what changed" -- loose-ends
git push origin gh-pages
```

Commit only `loose-ends/`; other projects in that repo often have unfinished changes. The build prints a version, and the same one shows
at the bottom of the game's menu. Installed copies show "A new version is ready". If a download is incomplete, the old version carries on.

## Tested, and not

- Checked in Chrome at phone size, including the live game with the network off.
- Confirmed on Tylor's iPhone: the header fix.
- Not confirmed on an iPhone: photo picking, pinch, saving pictures, very large photos, and how the newest animations feel.

## Open questions

- Your photo: how does a close-up of a real face look? Do the camera, pinch and Save picture work on the iPhone?
- Hanging columns: better than falling? Should it be the default?
- The scarf leaves about a quarter of the tray empty underneath when hanging. Is a shorter tray better?

Ideas not built: two-tone yarn, buttons that pin a column, zips that clear a row, a finished picture that folds into a box,
two twists per level after level 20.

## History (2026)

| Date | What happened |
|---|---|
| 26 Dec | Versions 1 to 3: slower and denser, tallest column first, Turn, difficulty that follows you, the scarf, sewing-tin look |
| 27 Dec | Published as an offline Home Screen app, with dark mode, a bigger picture and plain stitches |
| 28 Dec | Header blur fixed; claude.ai copy removed |
| 29 Dec | Your photo, rounder bobbins, hanging columns (version a2fd921862) |
| 30 Dec | Source moved out of the box project to `sandbox/loose-ends/source`; the game itself is unchanged |

The original build notes are in `docs/` (SPEC-1, 2, 3). Where they disagree, the later one wins, and this README and the code win over all
three. Their file paths are from before the move.
