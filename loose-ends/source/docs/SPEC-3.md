# Loose Ends, version 3: Turn, difficulty that follows you, the Scarf

Tylor chose these on 2026-12-26. Everything in SPEC-2 stays: slow winding, dense pictures, tallest column first. Step A = Turn + difficulty. Step B = Scarf.

## A1. Turn
Once per level, turn the picture a quarter turn, left or right (the player picks). It falls to its new bottom edge.
- **Exact rule.** The standing stitches (columns resting on the bottom, heights rem[c]) rotate 90° as a block, then every new column drops to the new bottom, closing gaps.
  Turned right (clockwise): the old right edge becomes the bottom and the old bottom row becomes the left column. Left is the mirror. Stitch counts per colour never change.
  Grid, w and h therefore belong to the *state* now, not only the level: snapshot, undo, save, restore, restart and the sim all carry them. Undo can undo a turn and gives it back.
- Only when nothing is winding; otherwise the button waits, disabled. It needs no free slot, so it can rescue a jam: the jam card offers it. Racked bobbins start winding from the new edge at once.
- It isn't one of the "helpers" bought by trouble: it's a move. Solutions store it as a step among the taps, and replay proves it.
- **Levels.** Introduced at level 6 with one line: "Turn the picture once per level. Everything falls to its new bottom edge." From 6 on every level has it. About half of levels from 8 up are *turn levels*: the stored solution uses it
  between 30% and 75% of the way through, and the board is chosen so that it matters: report bot win rates with and without turning, and aim for at least 0.15 between them on turn levels.
  Bots need a sensible turn policy (consider both directions when tight, by how much racked and takeable yarn each frees).
- **Preview.** Pressing Turn opens a small choice in place: two buttons, left and right, each with a tiny true picture of the result after falling, and Cancel. The decision should be readable, not a gamble.
- **Look.** The whole piece rotates in the tray (~450 ms), then falls column by column with a slight stagger and a soft landing. This is the showpiece moment: make it lovely. Reduced motion: straight cut. The tray fits either shape without the layout jumping.

## A2. Difficulty that follows you
- While playing a main level, record: jams, restarts, helpers used, turn used, lowest free slots, share of taps made at two free slots or fewer, won. Kept only on this device; nothing is sent anywhere.
- One number, `heat`, −3 to +3, starting 0. After a level: comfortable win (no jam, no helper, rarely tight) +1; tight clean win +0.5; win with a helper 0; won after a jam or restart −0.5; three or more jams or restarts −1. Breathers never raise it.
- Heat shifts the curve's `aim` (about ±0.07 a step), clamped to 0.12–0.80, and never touches winding speed or picture density. It moves the obstacles only through what the search already varies. Levels are deterministic for (level, heat rounded to 0.5).
- The next level is pre-made around 60% through the current one with the best guess of heat; if the final heat differs by 1 or more, remake it. Going to the next level should still feel instant in normal play.
- After three jams on one level, the jam card also offers "Try an easier version" (same level number, heat −1.5 for that level).
- Menu: "Difficulty: follows you" toggles to "Difficulty: fixed" (heat 0). Show plain words for where it is now: gentler, steady, harder. No scores or judgement.
- Today's picture and the Scarf are the same for everyone: heat never applies.
- Test with simulated players of three strengths over 40 levels: each should settle within ~10 levels, without swinging, and end nearer their comfortable win rate than with fixed difficulty. Report the numbers.

## B. The Scarf
One piece that never ends. Unravel as much as you can before you jam. Score is length: one row of the full width = 0.5 cm, shown in metres.
- **Today's scarf** (by local date, same for everyone, retry as often as you like, best kept) and **New scarf** (random). Keep best ever and best today on the device.
- **How it's built so it's always fair:** a chain of sections. Each section is an ordinary solvable level (a picture strip and its board, bobbins matching its stitches exactly) made with makeLevel's machinery. Section 2's picture sits on top of
  section 1's, and its board rows sit below section 1's; frozen numbers are offset by the bobbins before. Playing sections one after another is a proven solution of any length; good players overlap them. Replay-test the joined thing, not only the parts.
- **What you see:** the tray shows about 70 rows. New yarn lands in bands of a few rows across the full width, on top of the standing columns, as yarn is wound, so the picture stays around three quarters full, the skyline stays visible, and no column is starved
  in a way that breaks the proof. The landing rule must be a deterministic part of the engine (a function of stitches wound, never of time). The board shows at most 8 rows; when the top row is empty the board moves up and a new row slides in below.
- Sections are ~35–45 bobbins, 64 wide, made ahead in the worker, always two in hand. Difficulty climbs: aims .75, .65, .55 … to .25 by section 8, then flat, with density, colours and obstacles rising; each section uses its own patchwork and pair of paints for gutter so progress is visible.
  A thin woven stripe marks each section, and each whole metre is announced quietly.
- Helpers: as in a level; finishing a section gives one undo back (max 3). No Turn here.
- End: the jam card shows the length, today's best and best ever, "Try again" and "New scarf". The finished scarf appears as one long knitted strip of everything you unravelled, saveable as a tall picture.
- Saves and resumes exactly. A run of 15+ minutes must not slow down or grow memory without limit.
- Menu wording: "Levels", "Today's picture", "The scarf".

## A3. Softer look (Tylor: "polish up the graphics a bit, the bobbin tray needs a little love, move away from brutalist a bit")
This replaces the Look rules in SPEC.md and SPEC-2.md where they differ. The idea: **a nicely made sewing tin.** Pressed, painted metal with rounded corners and soft light, holding glossy-painted wooden-feeling bobbins. Tactile and warm, still crisp and flat-ish.
Not candy-mobile-game glass and purple, not cream-and-serif, not grey concrete. The knitted picture stays the loudest thing on screen.
- **Ground:** no more asphalt grey edge to edge. Each level's ground is a pale, quiet tint taken from its own palette (hand-picked tint per paint: sky, mint, lilac, blush, butter, stone), clearly lighter and duller than any yarn, so levels feel different.
  Text a deep ink tinted to match, not pure black. All text at least 4.5:1.
- **Bobbin tray (most of the effort):** one single pressed tray with a rolled rim, 18–22 px outer corners and a slight inner shade at the top edge, not a grid of separate tiles. In it, soft round wells. Blocked bobbins sit down in their well with only the top showing;
  ready ones stand up out of it with a small contact shadow, and rise with a gentle spring when freed. Empty wells stay as shallow dimples, so the cleared area still looks like part of the tray.
  Drop the white tiles behind ready bobbins and the heavy black outlines: use a darker shade of the bobbin's own colour for its edge, a rounder flange, a soft highlight and visible wound thread. Ready versus blocked must remain obvious at 39 px, also for white, yellow and black bobbins, and in greyscale.
- **Rack:** a matching shallow rail with seven rounded cradles, same material. Counts in softer weight numerals beneath. Last-slot warning: the cradle glows in a warm tint with the knot mark; no dashed yellow-and-black hazard box.
- **Picture tray:** same rolled rim and corner radius (clip the knit's corners slightly), interior a deep tint of the level's ground instead of flat grey, faint inner shade at the top. A soft lip where threads come out.
- **Ice:** a rounded, slightly cloudy cube with one highlight and a clear number; not a faceted diagram. **Wrapped:** a little paper parcel, soft folds. **Rope:** rounder, real cord with a small knot. **Box:** a tiny folded painted-metal box in a level paint with a rounded opening on the feeding side; count on its face.
- **Buttons:** helpers become rounded tool buttons with a simple drawn icon, short label and count badge, painted-metal feel, pressing down when tapped: Undo, Slot, Take any, Turn, Restart (Restart may move to the menu if five are crowded; Turn must be prominent). Menu becomes a round icon button with an accessible name.
- **Type:** keep Anybody for the title and big moments but at a softer weight and normal width; everything else Schibsted Grotesk. Sheets and cards: larger radius, a light scrim, no black borders.
- Shadows small, tinted with the ground colour, one light direction (from above) everywhere. Motion short and springy, not bouncy. Reduced motion respected.
- Performance unchanged: pre-render sprites; no live blur or filters on moving things.
- Try two or three takes of the tray and bobbins side by side at 390 px, choose with your eyes, and say why. Then check every state together: level 1 start, level 12 crowded, last slot, jam, win, menu, and one level each with a mostly white, mostly dark and mostly yellow palette.
