// What is kept between visits. Version 2; version 1's half-played levels are dropped, but its
// settings and the highest level reached carry over.

export const KEY = 'looseends.v2';
/** Which generator the stored levels came from. Bump it when pictures or the search change. */
export const GEN = 4;
const OLD = 'looseends.v1';

export const SCARF_KEY = `${KEY}.scarf`; // the scarf in hand
export const levelKey = (which) => `${KEY}.g${GEN}.${which}`;
const count = (v) => (Number.isInteger(v) && v >= 1 ? v : 1);

export const fresh = () => ({ v: 2, gen: GEN, mode: 'main', level: 1, highest: 1, sound: true, marks: false, seen: {}, games: {}, heat: 0, rated: 0, fixed: false, look: 'auto', plain: false, hang: false, scarf: { day: 0, today: 0, ever: 0 }, rec: null, easier: null, photoColours: 'photo' });

/** `storage` is localStorage or anything like it; it may throw. */
export function load(storage) {
  const out = fresh();
  const read = (key) => {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
  };
  const now = read(KEY), old = read(OLD);
  if (now?.v === 2) Object.assign(out, now);
  if (old) {
    // the highest level is never lost, whatever else happens
    out.highest = Math.max(count(out.highest), count(old.level));
    if (now?.v !== 2) {
      out.sound = old.sound !== false;
      out.marks = old.marks === true;
    }
  }
  out.highest = Math.max(count(out.highest), count(out.level));
  out.level = count(out.level);
  if (!['auto', 'light', 'dark'].includes(out.look)) out.look = 'auto';
  out.plain = out.plain === true;
  out.hang = out.hang === true;
  if (out.photoColours !== 'paint') out.photoColours = 'photo';
  out.scarf = { day: 0, today: 0, ever: 0, ...out.scarf };
  out.rated = Number.isInteger(out.rated) && out.rated > 0 ? out.rated : 0;
  out.heat = Number.isFinite(out.heat) ? Math.min(3, Math.max(-3, out.heat)) : 0;
  if (now?.v === 2 && now.gen !== GEN) {
    // made by an older generator: drop the levels and half-played boards, keep everything else
    out.gen = GEN;
    out.games = {};
    for (const which of ['main', 'today', 'next', 'photo']) {
      for (const k of [`${KEY}.${which}`, ...Array.from({ length: GEN - 3 }, (_, i) => `${KEY}.g${i + 3}.${which}`)]) {
        try { storage.removeItem(k); } catch { /* it stays, unread */ }
      }
    }
  }
  if (old) {
    // write the new record before taking the old one away
    if (save(storage, out)) for (const k of [OLD, `${OLD}.main`, `${OLD}.today`]) try { storage.removeItem(k); } catch { /* it stays */ }
  }
  return out;
}

export function save(storage, store) {
  try {
    storage.setItem(KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/** Winning level L: the next one opens, and counts as reached. */
export function won(store, level) {
  store.level = level + 1;
  store.highest = Math.max(store.highest, level + 1);
}

/** Keep the longest, ever and for today's; lengths in stitches wound. */
export function scarfBest(store, wound, day) {
  store.scarf.ever = Math.max(store.scarf.ever, wound);
  if (!day) return;
  if (store.scarf.day !== day) store.scarf = { ...store.scarf, day, today: 0 };
  store.scarf.today = Math.max(store.scarf.today, wound);
}
