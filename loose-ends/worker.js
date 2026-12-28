// The heavy work, off the main thread: turning pixels into stitches, and finding a level.
import { makeLevel } from './levels.js';
import { knitScored } from './picture.js';
import { makeSection } from './scarf.js';
import { stitch, makePhotoLevel } from './photo-stitch.js';

const jobs = { level: (input) => makeLevel(input), knit: (args) => knitScored(...args), section: (a) => makeSection(a.seed, a.k, a.check), stitch: (a) => stitch(a.px, a.gw, a.gh, a), photo: (a) => makePhotoLevel(a) };

self.onmessage = (e) => {
  const { id, type, input } = e.data;
  try {
    self.postMessage({ id, out: jobs[type](input) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
