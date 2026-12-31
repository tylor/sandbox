// Just enough PNG: opaque pictures, no dependencies.
import { deflateSync } from 'node:zlib';

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, 'latin1'), data]); return Buffer.concat([u32(data.length), body, u32(crc(body))]); };
const png = (w, h, depth, kind, raw, extra = []) => Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([depth, kind, 0, 0, 0])])),
  ...extra, chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]);

/** One flat colour, a bit a pixel: a launch screen of a few hundred bytes. */
export function flat(w, h, hex) {
  const colour = Buffer.from(hex.slice(1), 'hex');
  return png(w, h, 1, 3, Buffer.alloc(h * (1 + Math.ceil(w / 8))), [chunk('PLTE', colour)]);
}

/** RGBA pixels, written without the alpha. */
export function opaque(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.copy(raw, y * (1 + w * 3) + 1 + x * 3, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return png(w, h, 8, 2, raw);
}
