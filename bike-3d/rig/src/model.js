// Opens the packed files that export.py writes.
import * as THREE from "three";

const KIND = { i16: Int16Array, u16: Uint16Array, u32: Uint32Array, i8: Int8Array, u8: Uint8Array, f32: Float32Array };

export async function open(url, onBytes = () => {}) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} didn't load`);
  const bits = [], reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; bits.push(value); onBytes(value.length); }
  let blob = new Blob(bits);
  const two = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (two[0] === 0x1f && two[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
  const buf = await blob.arrayBuffer(), n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  head.get = ([at, count, kind]) => new KIND[kind](buf, 4 + n + at, count);
  return head;
}

// Numbers are stored axis by axis; put them back point by point.
function points(a, wide, lo, span, full) {
  const n = a.length / wide, out = new Float32Array(a.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < wide; k++) out[i * wide + k] = lo[k] + (a[k * n + i] / full) * span[k];
  return out;
}

export function geometry(file, d) {
  const g = new THREE.BufferGeometry(), n = file.get(d.ao).length;
  g.setAttribute("position", new THREE.BufferAttribute(points(file.get(d.p), 3, d.lo, d.span, 65535), 3));
  const q = file.get(d.n), nor = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nor[i * 4 + k] = q[k * n + i];
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nor, 4), 3, 0, true));
  g.setAttribute("ao", new THREE.BufferAttribute(new Uint8Array(file.get(d.ao)), 1, true));
  if (d.uv) g.setAttribute("uv", new THREE.BufferAttribute(points(file.get(d.uv), 2, d.ulo, d.us, 65535), 2));
  if (d.rest) g.setAttribute("rest", new THREE.BufferAttribute(points(file.get(d.rest), 3, d.rlo, d.rs, 65535), 3));
  if (d.si) {
    const flip = (a, C) => { const o = new C(a.length); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) o[i * 4 + k] = a[i * 4 + k]; return o; };
    g.setAttribute("skinIndex", new THREE.BufferAttribute(flip(file.get(d.si), Uint8Array), 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(flip(file.get(d.sw), Uint8Array), 4, true));
  }
  const step = file.get(d.i), idx = n > 65535 ? new Uint32Array(step.length) : new Uint16Array(step.length);
  for (let i = 0, v = 0; i < step.length; i++) { v += (step[i] >>> 1) ^ -(step[i] & 1); idx[i] = v; }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
