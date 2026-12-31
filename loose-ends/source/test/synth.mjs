// Patchwork-like stitch grids for tests in Node, no canvas needed.
import { mulberry32 } from '../js/patterns.js';

export function synth(w, h, colours, seed) {
  const rnd = mulberry32(seed * 97 + 5);
  const cells = new Array(w * h).fill(0);
  const paint = (x0, y0, x1, y1, fn) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cells[y * w + x] = fn(x - x0, y - y0);
  };
  const cuts = [0, Math.round(w * (0.3 + rnd() * 0.15)), Math.round(w * (0.62 + rnd() * 0.12)), w];
  let k = Math.floor(rnd() * colours);
  for (let i = 0; i < 3; i++) {
    const mid = Math.round(h * (0.35 + rnd() * 0.3));
    for (const [y0, y1] of [[0, mid], [mid, h]]) {
      const bg = k % colours, fg = (k + 1 + Math.floor(rnd() * (colours - 1))) % colours, s = 4 + Math.floor(rnd() * 4), kind = Math.floor(rnd() * 3);
      k++;
      paint(cuts[i], y0, cuts[i + 1], y1, (x, y) => {
        if (kind === 0) return (x % s) < s / 2 && (y % s) < s / 2 ? fg : bg;
        if (kind === 1) return (x + y) % (s * 2) < s ? fg : bg;
        return y % (s * 2) < s ? fg : bg;
      });
    }
  }
  // the gutters
  for (const x of cuts.slice(1, -1)) paint(x - 1, 0, x + 1, h, () => colours - 1);
  return { w, h, cells };
}
