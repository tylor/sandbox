import * as THREE from 'three';
export function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
export const wood = (base = [168, 134, 104], vary = 14) => canvasTex(512, 512, (g, w, h) => {
  const n = 8, ph = h / n;
  for (let i = 0; i < n; i++) for (let k = 0, x = -rnd(0, 200); x < w; k++) {
    const len = rnd(180, 300), d = rnd(-vary, vary); g.fillStyle = `rgb(${base.map(v => v + d | 0)})`; g.fillRect(x, i * ph, len, ph);
    g.strokeStyle = 'rgba(60,35,20,.07)'; for (let q = 0; q < 7; q++) { const y = i * ph + rnd(2, ph - 2); g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + rnd(-3, 3)); g.stroke(); }
    g.fillStyle = 'rgba(40,25,15,.35)'; g.fillRect(x, i * ph, 1.5, ph); g.fillRect(x, i * ph, len, 1); x += len;
  }
});
export const slats = () => canvasTex(256, 256, (g, w, h) => {
  for (let i = 0; i < 16; i++) { const d = rnd(-10, 10); g.fillStyle = `rgb(${196 + d | 0},${122 + d | 0},${66 + d | 0})`; g.fillRect(0, i * 16, w, 13); g.fillStyle = '#4a2a16'; g.fillRect(0, i * 16 + 13, w, 3); }
});
export const paver = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#8d8a85'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) { const d = rnd(-12, 12); g.fillStyle = `rgb(${158 + d | 0},${155 + d | 0},${150 + d | 0})`; g.fillRect(x * 64 + (y % 2) * 32 + 1, y * 32 + 1, 62, 30); }
});
export const noise = (r, g0, b, v = 10) => canvasTex(256, 256, (g, w, h) => {
  const im = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const d = rnd(-v, v); im.data.set([r + d, g0 + d, b + d, 255], i * 4); } g.putImageData(im, 0, 0);
});
export function label(text, { fg = '#fff', bg = null, size = 64, font = 'Davis', pad = 24, w: minW = 0 } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); const lines = text.split('\n'); g.font = `700 ${size}px ${font}, Arial`;
  c.width = Math.max(minW, ...lines.map(l => g.measureText(l).width)) + pad * 2; c.height = lines.length * size * 1.15 + pad * 2;
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.font = `700 ${size}px ${font}, Arial`; g.fillStyle = fg; g.textBaseline = 'top'; g.textAlign = 'center'; lines.forEach((l, i) => g.fillText(l, c.width / 2, pad + i * size * 1.15));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { tex: t, aspect: c.width / c.height };
}
