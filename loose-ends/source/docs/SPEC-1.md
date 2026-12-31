# Loose Ends: build spec

A yarn-pulling puzzle. A knitted patchwork, composed by our own art rules (../STYLE-RULES.md, ../js/patterns.js),
hangs above a board of bobbins. Tap a bobbin and it winds in stitches of its colour from the bottom of the picture.
Clear the picture before the rack jams. Phone first (390×844), good on desktop too.
Same genre as mobile yarn games, but our own name, art, look and levels: copy no assets, icons or layouts from them.
No ads, purchases, lives, timers or fake currency.

## Rules
- **Picture**: grid of stitches. A stitch is *loose* when nothing remains below it in its column.
- **Rack**: 7 slots. A bobbin in the rack winds every loose stitch of its colour, which loosens more, until it is full
  (its number hits 0). A full bobbin leaves and frees its slot. Same-colour bobbins fill oldest first.
- **Board**: a bobbin can be taken if it's in the top row, or touches (4-way) an empty cell connected through empty cells to the top.
- **Win**: picture gone (then the board is empty too). **Jam**: every slot is held once everything has settled.
- Obstacles, introduced one at a time with a one-line explanation the first time each appears:
  *frozen* (a number, thaws after that many bobbins have been taken in total), *wrapped* (colour hidden until it can be taken),
  *tied pair* (two neighbours taken together, needs both reachable and two free slots),
  *box* (faces one neighbouring cell and pushes its next bobbin there whenever that cell is empty; shows how many are left; is itself solid until empty, then becomes an empty cell).
- Helpers per level: Undo ×3, One more slot ×1, Take any bobbin ×1 (ignores reachability, not for frozen). Restart always.
  On a jam, offer whichever of these can still help, then Restart.

## Files
```
game/engine.js    pure rules: createState, canTake, take(id) -> events, settle, undo via snapshots, status
game/levels.js    pure: makeLevel({grid, palette, level, seed}) -> level with a stored solution
game/picture.js   browser: compose() -> SVG -> small canvas -> clean stitch grid
game/view.js      canvas picture and yarn, DOM bobbins
game/main.js      screens, storage, sound
game/index.html, game/game.css, test/game.test.mjs (picked up by test/index.js)
```
Plain ES modules, no build, no libraries, Google Fonts only, relative paths, works from any folder. No alert/confirm/window.open.
Reuse ../js/patterns.js and ../js/save.js unchanged if possible; additive exports only, and all 24 existing tests must still pass.

**Settling is instant and logical; animation only replays it.** `take()` returns ordered events (wind stitch r,c -> bobbin; bobbin full; box pushed;
thawed; revealed; won; jammed). Taps are accepted while yarn is still moving, judged against the logical state, never the animation. The result must never depend
on tap speed. A slot that is logically free but still animating can be reused: give the arriving bobbin the next visually free place, or hasten the old one.

## Making levels (every level must be provably winnable)
1. Grid from picture.js: about 44×40 at level 1, growing to 64×58. compose() with 5–9 zones, large motif scale so every feature is ≥3 stitches,
   5 colours early ('team' mood) up to 9 later. Rasterise at 6× or more, take the majority paint per stitch, quantise to exact paints, absorb specks smaller than 4 stitches.
   It must still clearly read as the art. Pick from several seeds by a score (readable, colours balanced, no colour under 3%).
2. Split each colour's stitch count into bobbins (capacity about 40–90, so 28 bobbins early to ~75 later; last one takes the remainder, never under 12).
3. Find a take order with a randomised greedy search that never holds more than `7 - slack` slots (slack 3 early, 1 late). Then lay that order on the board through a
   randomly grown valid sequence of reachable cells, adding obstacles only where that order stays legal. Board 7 columns on phones (rows as needed, up to ~11), all visible without scrolling at 390×844.
4. Replay the stored solution through engine.js. If it doesn't win, retry with the next seed. Must take <1.5 s on a phone; do it while showing the picture knitting itself in.
5. Difficulty: also play ~20 random-but-sensible bots; early levels most bots win, later ones few do. Level curve: 1–3 no obstacles; wrapped from 4; frozen from 6; tied from 9; box from 12;
   every fifth level is a breather. Levels endless. Plus **Today's picture**, seeded by the local date, medium difficulty.

Tests: engine rules one by one; confluence (any winding order gives the same settled state); undo restores exactly; 60+ generated levels across the curve all won by their stored solution, using
synthetic patchwork grids in Node plus 3 grids captured from the real picture.js as JSON fixtures; bobbin capacities sum to the stitch count for every colour; no deadlocked frozen/tied/box. Test suite under ~40 s total; split into files that run in parallel.

## Look
Belongs to Loudbox: asphalt-grey ground (#B7BBBE) edge to edge, black text, white controls, Anybody 800 for the title and big numbers, Schibsted Grotesk for the rest.
All colour comes from the yarn. No gradients, card shadows, glossy ice, purple, emoji, all-caps labels or stars. Fixed light scheme.
- Stitches: real knit "V" pairs, two leaning lozenges with a slightly darker valley, so the picture looks knitted up close and like flat cut-paper art from a metre away.
  Hung from a thin aluminium bar at the top. The bottom edge is ragged as it unravels; just-loosened stitches wobble a little.
- Bobbins: painted aluminium spools seen slightly from above, in flat shapes with one darker side and wound-yarn lines. Reachable ones stand up tall; blocked ones lie low as flat discs. Full ones are fat, empty ones thin: winding visibly fills them.
  Remaining count beneath each rack slot.
- Yarn: one continuous strand per active bobbin from its current stitch, sagging and swinging as it whips along the row. Winding is quick and satisfying (a 60-stitch bobbin in about 0.9 s, several at once), and speeds up when more taps are queued.
- Frozen = pale flat faceted block with big number. Wrapped = brown-paper disc with "?". Tied = a real rope loop round both. Box = a small Loudbox crate with an open side showing its direction and its count.
- "Marks" toggle: a distinct simple motif on every bobbin and stitch colour, for colour-blind play (dots, bars, cross, triangle, wave, ring, chevron, square, slash).
- Neighbouring paints must be easy to tell apart at bobbin size; if two paints in a level are too close (ΔE < 20), swap one.
- Sound: soft WebAudio plucks pitched by colour, a small thunk when full. Sound toggle, remembered. Nothing plays before a tap.
- Win: the finished picture knits itself back in, full size, with Next level, and **Save as wallpaper**: the same design at full quality from renderZones (this screen's size, PNG) through saveFile().
- Reduced motion: no whip or wobble, stitches vanish in quick blocks.
Layout, phone: top strip (level name, progress as "12 of 48 bobbins", menu), picture ~38% of height, rack, board, helpers strip. Desktop: picture and rack left, board right.
First screen is the game itself, mid-level-1, ready to tap; one short line of help: "Tap a bobbin. It winds in loose yarn of its colour, from the bottom up."
Save level, state, helpers and toggles in localStorage (try/catch); closing and reopening resumes exactly. DOM buttons for bobbins with labels such as "Navy, 62 stitches, ready"; aria-live for win/jam; 44px targets (board cells may be 40px on small phones).
Links to the box and the wallpaper maker in the menu only. When `window.claude` exists, anything using the URL is hidden.
