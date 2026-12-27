// The heavy work, off the main thread: turning pixels into stitches, and finding a level.
import { makeLevel } from './levels.js';
import { knitScored } from './picture.js';
import { makeSection } from './scarf.js';

const jobs = { level: (input) => makeLevel(input), knit: (args) => knitScored(...args), section: (a) => makeSection(a.seed, a.k, a.check) };

self.onmessage = (e) => {
  const { id, type, input } = e.data;
  try {
    self.postMessage({ id, out: jobs[type](input) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
