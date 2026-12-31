// The sewing tin: one pale tint per level, taken from the level's own paints, and everything that
// follows from it. Pure.

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');

// ground, a deep ink to match, and the deeper tint inside the picture tray
export const TINTS = {
  sky: { ground: '#D2E0E9', ink: '#1B2D3C', deep: '#8CA6B9' },
  mint: { ground: '#D3E3DA', ink: '#16322A', deep: '#8BAC9C' },
  lilac: { ground: '#DEDAE9', ink: '#2B2442', deep: '#A09AB8' },
  blush: { ground: '#EBDADA', ink: '#3D232A', deep: '#B89A9D' },
  butter: { ground: '#EBE3CA', ink: '#362D17', deep: '#806256' },
  stone: { ground: '#DDDAD3', ink: '#2D2A25', deep: '#625A50' },
};
const OF = {
  white: 'stone', black: 'stone', grey: 'stone', mist: 'stone', navy: 'sky', blue: 'sky', sky: 'sky',
  red: 'blush', coral: 'blush', hotpink: 'blush', blush: 'blush', orange: 'butter', butter: 'butter', yellow: 'butter',
  grass: 'mint', mint: 'mint', seafoam: 'mint', teal: 'mint', lilac: 'lilac', purple: 'lilac',
};

/** A level's tint: its paints take turns, so that neighbouring levels feel different. */
export function themeFor(palette, level) {
  const names = [...new Set(palette.map((p) => OF[p.id] || 'stone'))];
  const name = names[level % names.length];
  return { name, ...TINTS[name] };
}

/* ---------- the same tin at night ---------- */

// each tint again, deep and low-glare: a dark ground, a pale ink of the same leaning, the tray a step up
export const NIGHT = {
  sky: { ground: '#131C24', ink: '#D8E4EC', deep: '#3C4D5C' },
  mint: { ground: '#121E19', ink: '#D7E8DF', deep: '#385046' },
  lilac: { ground: '#1B1826', ink: '#E2DDEF', deep: '#48425E' },
  blush: { ground: '#231A1C', ink: '#EEDFE0', deep: '#59444A' },
  butter: { ground: '#201C12', ink: '#ECE3C9', deep: '#514830' },
  stone: { ground: '#1B1A18', ink: '#E5E1D8', deep: '#4A4842' },
};
/** A pale rim for the dark paints, which would otherwise sink into the night. */
export const NIGHT_RIM = '#AEB6CC';
/** Paints darker than this (see light() in view.js) take the pale rim at night. */
export const NIGHT_DARK = 110;

const luminance = (h) => rgb(h).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
/** WCAG contrast, 1 to 21. */
export function contrast(a, b) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

/** 'auto' | 'light' | 'dark', and what the device says: is it night? */
export const isNight = (look, deviceDark) => (look === 'dark' ? true : look === 'light' ? false : !!deviceDark);
export const LOOKS = ['auto', 'light', 'dark'];

/** Every surface colour for a tint, by day or night. All six-figure hex but the shade's numbers. */
export function surfaces(name, night) {
  const { ground, ink, deep } = (night ? NIGHT : TINTS)[name];
  const lift = (k) => mix(ground, night ? ink : '#ffffff', k);
  const face = lift(night ? 0.09 : 0.55), faceLow = lift(night ? 0.055 : 0.18), card = lift(night ? 0.11 : 0.72);
  // a ring that can be told from anything a button sits on: as quiet as it can be while still 3 to 1
  let k = 0.3, edge = mix(ground, ink, k);
  while (k < 1 && [ground, face, faceLow, card].some((bg) => contrast(edge, bg) < 3.05)) edge = mix(ground, ink, (k += 0.02));
  return {
    ground, ink, deep, face, faceLow, card, edge,
    well: night ? mix(ground, ink, 0.2) : mix(face, ink, 0.07),
    onInk: night ? ground : '#ffffff',
  };
}

/** CSS custom properties. */
export function vars(name, night) {
  const s = surfaces(name, night);
  const [r, g, b] = rgb(s.ink);
  return {
    '--ground': s.ground, '--ink': s.ink, '--deep': s.deep,
    // the colour of shadows: the ink by day, black by night
    '--shade': night ? '0 0 0' : `${r} ${g} ${b}`,
    '--face': s.face, '--face-low': s.faceLow, '--card': s.card, '--edge': s.edge, '--on-ink': s.onInk,
    // the light catching a rim, and the floor of a well
    '--hi': night ? 'rgb(255 255 255 / .09)' : '#ffffff',
    '--well': night ? s.well : `rgb(${r} ${g} ${b} / .07)`,
  };
}
