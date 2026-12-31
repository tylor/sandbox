# Loose Ends, version 2: denser, slower, meaner

Tylor played v1: "the original is more satisfying"; first levels "wayyy too easy", "too quick". A screen recording of the original was measured.
Where this file and SPEC.md disagree, this file wins. Still our own art, name, look and levels: copy none of theirs.

| | Original, measured | v1 | v2 |
|---|---|---|---|
| Stitches | 90 × 90 | 44 × 40 at level 1 | 72 × 68 at level 1 → 92 × 88 by level ~12, and varying level to level |
| Bobbins | 100, of about 80–95 | 28, of about 60 | ~55 at level 1 → ~100; capacity 65–98, typical 85 |
| Winding, per bobbin | 10 stitches/s, constant | 67/s | 11/s, constant |
| One bobbin | about 9 s | 0.9 s | about 8 s, several at once |
| Board | 10 × 8 | 7 × 4–9 | 8 × 7 at level 1 → 10 × 8 |
| Picture | falls as it is pulled from below | erased upwards | falls |

## 1. The picture falls (the biggest difference)
Yarn always leaves at the picture's bottom edge, which never moves. When a stitch goes, everything above it in that column drops one row, so
the image shears and melts while the top grows ragged. Engine data stays as is (rem per column); only drawing changes:
stitch (c, r) is drawn at row r + (h - rem[c]). Each column is a pre-rendered strip; redraw only columns that moved; ease each drop (~90 ms, tiny settle).
The hanging bar goes. The picture stands in an open-topped aluminium tray: thin side rails, a feed lip along the bottom, and a dark flat
interior (deep asphalt, clearly distinct from navy and black paint) revealed above. On phones the picture runs the full width of the screen.

## 2. Winding in real time

**Which column a bobbin takes from (the rule, in the engine and on screen alike).** Winding goes in rounds. In
each round every unfilled bobbin, oldest first, takes one stitch from the **tallest column whose bottom stitch is
its colour; on a tie, the leftmost**. Bobbins of one colour wind side by side this way. Full bobbins stop, so the
order changes the outcome: `engine.wind()` is the exact definition. The view walks to the engine's targets,
choosing the tallest matching column above its target, leftmost on a tie. This replaces any "nearest" or sweep
wording below.
- Keep engine.js's instant, logical settling as the truth. The view becomes its own small simulation that walks toward it:
  each racked bobbin has a target `left` from the engine; each column has a target rem. At 11/s each bobbin that still needs yarn takes from the column the rule above picks, among
  columns above their target. Every take still leaves the targets reachable; prove that in a test
  (random timings and interleavings, taps arriving mid-wind, always end exactly at the engine's state, never stall).
- Same-colour bobbins wind side by side, taking turns.
- **A slot is only free when it looks free.** A tap needs as many visibly free slots as it takes (pair = 2). Otherwise shake, and say
  "The rack is full. Wait for a bobbin to finish." This makes waiting a decision. No tap queue, no hurrying old bobbins along.
- Jam/win is announced only when all winding has finished. Undo snaps to the earlier state cleanly even mid-wind.
- When the last bobbin has been taken, winding ramps up to about 4× for a finale. Nothing else changes the speed.
- One free slot left: that slot shows a clear warning (our own mark, not a red triangle). Announce politely, once each time.
- Backgrounded tab: pause, no giant catch-up step. Saving mid-wind and reopening resumes at the settled state.

## 3. Feel
- You must see each wrap go on: yarn is laid turn by turn along the spool, then a second layer. A thin thread runs from the exact stitch to the exact turn, and its
  far end glides along the bottom edge, it doesn't teleport for neighbouring columns.
- Count ticks down one by one. Full: a brief squash, a pop, the bobbin leaves (~250 ms), the slot opens. Several finishing within a couple of seconds may escalate slightly (pitch up). No stars, no praise words, no currency.
- Sound follows the new pace: a very soft tick per wrap, limited in total, thunk on full, crack on thaw.
- Ready bobbins: tall with a black outline. Blocked: low discs with no outline. The difference must be obvious at 39 px wide.
- Frozen must read as ice around a bobbin at a glance: its colour shows clearly through a pale faceted block, with the number large on top; every frozen number ticks down visibly on every tap; a short shatter on thaw.
  Frozen may also be wrapped (? inside the ice) or half of a tied pair.
- Box: clear which way it feeds and how many are left; the new bobbin slides out of it.
- Reduced motion: no easing, shatter or squash, but the same winding pace (the pace is a rule of play now).

## 4. Denser pictures
- 7–14 zones, 7–8 paints at level 1, up to 10–11 later (keep them ΔE-apart; extend POOL checks if needed). Features 2–5 stitches, with real scale jumps per STYLE-RULES 3 and 4:
  fine speckle, small dots, thin zigzags beside one or two giant shapes. More of the motif list than CHUNKY uses now. Rework scoreGrid: it currently rewards calm.
- Vary density on purpose between levels: roughly a third bold, a third mixed, a third very fine.
- It must still read as the painted-bike art at arm's length. Look at a sheet of 24 and fix the ugly ones at the rule level.

## 5. Harder from the start
- Every obstacle in the first four levels: level 1 frozen; 2 boxes; 3 wrapped; 4 tied pairs. Short explainers as now, not covering the picture's bottom edge, rack or board. By level ~8 counts like
  the original's: ~20 frozen (thaw numbers spread from 6 to ~75% of the bobbins), ~10 wrapped, 5–7 boxes holding 3–4, 2–4 pairs.
- `aim` for the existing bots, with no helpers: level 1 0.65, level 2 0.5, level 3 0.4, then easing to 0.22 by level 10; breathers every fifth 0.5; floor 0.12. Every level still proven winnable by replay.
  Also report, per level, the lowest number of free slots along the stored solution, and the share of a level spent at two free slots or fewer: v2 should be tight for real stretches, not only at the end.
- Today's picture: like level 8.

## 6. Making them fast enough
Grids are 2–4× bigger. Write a fast eventless settle for the search and bots (consume whole runs per column); test it equals wind() on thousands of random cases.
Make the next level in the worker while the current one is played, and store it. Level 1 ships ready-made with its grid as a file, so first open is instant.
Target: any level made cold in < 2.5 s at 4× CPU throttle; next-level tap instant in normal play.

## 7. Layout at 390 × 844
Picture edge to edge at the top (~390 × 370, level name and menu may sit in a slim strip above), gap where the threads run (~45 px), rack with counts, board 10 columns (cells 39 × ~34), helpers. No scrolling. Check 360 × 640, 390 × 664 (Safari with its bars), 430 × 932 and desktop.
Progress reads "12 of 100 bobbins", counting finished ones.

## 8. Existing players
Bump the save version. Old half-played levels are dropped; settings kept; the highest level reached is kept, play restarts at level 1, and the menu gets
"Choose a level" up to the highest reached. Never lose the highest level.
