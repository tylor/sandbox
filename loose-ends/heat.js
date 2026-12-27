// Difficulty that follows you. Pure, and nothing here leaves the device.
//
// heat runs from -3 to +3 and starts at 0. Above 0 the player is doing well and levels ask more of them.
// It moves only the search's aim (the share of simple players who should get through); never the
// winding speed or the picture.

export const STEP = 0.07; // of aim, a step of heat above 0
export const EASY_STEP = 0.1; // and below it: someone struggling should feel it
export const AIM = { lo: 0.12, hi: 0.8 };
export const LIMIT = 3;
export const EASIER = 1.5; // what "Try an easier version" takes off, for that level
export const EASIER_AFTER = 3; // jams on one level

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Levels are made for heat in halves. */
export const half = (heat) => Math.round(clamp(heat, -LIMIT, LIMIT) * 2) / 2 || 0;
export const aimFor = (base, heat) => (heat ? clamp(base - (heat > 0 ? STEP : EASY_STEP) * half(heat), AIM.lo, AIM.hi) : base);

/** What is noted while one level is played (across its restarts). */
export const record = (level) => ({ level, jams: 0, restarts: 0, troubles: 0, helpers: 0, turned: 0, least: 7, taps: 0, tight: 0, won: false });

export function noteTap(r, free) {
  r.taps++;
  r.least = Math.min(r.least, free);
  if (free <= 2) r.tight++;
}
export function noteJam(r) {
  r.jams++;
  r.troubles++;
}
/** A restart out of a jam is the same trouble, not a second one; an untouched board is none at all. */
export function noteRestart(r, { jammed = false, touched = true } = {}) {
  if (!touched) return;
  r.restarts++;
  if (!jammed) r.troubles++;
}

const RARELY = 0.25; // the share of taps at two free slots or fewer that still counts as comfortable

/** How much one finished level moves the heat. */
export function change(r, breather = false) {
  let d;
  if (r.troubles >= 3) d = -1;
  else if (r.troubles) d = -0.5;
  else if (r.helpers) d = 0;
  else d = !r.taps || r.tight / r.taps <= RARELY ? 1 : 0.5;
  return breather ? Math.min(0, d) : d;
}
/** The first steps are whole ones, to find the player quickly; after that half, so it does not swing. */
export const SETTLED_AFTER = 8; // levels rated
export const after = (heat, r, breather, rated = 0) => clamp(heat + change(r, breather) * (rated < SETTLED_AFTER ? 1 : 0.5), -LIMIT, LIMIT);

export const word = (heat) => (heat <= -0.75 ? 'gentler' : heat >= 0.75 ? 'harder' : 'steady');
