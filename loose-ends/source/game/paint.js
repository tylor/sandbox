// The marks and the shades of a paint, shared by the board, the picture and the rack.

/* ---------- marks, for telling paints apart without colour (10 x 10 paths) ---------- */

export const MARKS = [
  'M3.4 5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0', 'M2 3.5h6M2 6.5h6', 'M5 2v6M2 5h6', 'M5 2.2 8 7.6H2z', 'M1.5 6c1.2-3 2.4-3 3.5-1s2.3 2 3.5-1',
  'M2.2 5a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0-5.6 0', 'M2 3.5 5 7l3-3.5', 'M2.7 2.7h4.6v4.6H2.7z', 'M2.5 7.5l5-5',
];

/* ---------- colour ---------- */

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const toward = (h, t, k) => '#' + rgb(h).map((v, i) => Math.round(v + (rgb(t)[i] - v) * k).toString(16).padStart(2, '0')).join('');
export const light = (h) => { const [r, g, b] = rgb(h); return 0.3 * r + 0.59 * g + 0.11 * b; };
// a bobbin's own edge: a darker shade of it, warmer for the pale ones, lighter for black
export const edge = (h) => (light(h) > 190 ? toward(h, '#3a2c14', 0.45) : light(h) < 50 ? toward(h, '#ffffff', 0.3) : toward(h, '#000000', 0.32));
export const shade = (h) => (light(h) < 45 ? toward(h, '#ffffff', 0.16) : toward(h, '#000000', 0.22));
export const inkOn = (h) => (light(h) > 140 ? '#141414' : '#ffffff');
