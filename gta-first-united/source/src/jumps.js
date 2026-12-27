// Shortcuts for testing. ?debug opens the free-fly camera with all of these in its panel; ?debug=<name> goes straight there, no title screen. main.js jump() does the setting up.
// name: [label, step, level, x, z, yaw (null = face the route), stars, places already found]
const E = -Math.PI / 2, W = Math.PI / 2, S = Math.PI, story = ['posts', 'hub', 'dining', 'legal', 'deck', 'court', 'foot'], all = [...story, 'cafe', 'showers', 'women', 'multi', 'home'];
import { SOCKS } from './socks.js';
export const JUMPS = {
  fly: ['Free-fly camera: go anywhere, through anything', 'free', 1, 24, -48, 0, 0, []],
  finale: ['The final scene', 'free', 5, 24.6, -34.4, 0, 5, all],
  roof: ['On the roof, just before the final scene', 'free', 5, 18.1, -34.8, 0, 5, all],
  last: ['By the elevator, everything found, roof just opened', 'free', 1, 18.1, -28.5, 0, 5, all],
  end: ['Good Deed Done screen', 'free', 5, 25.1, -35.55, 0, 5, all],
  van: ['Start at Chapel Arts, after the phone call', 'van', 1, 102.4, -122.6, S - .2, 0, []],
  arrive: ['Driving up to the building', 'van', 1, 62, -51.6, W, 0, []],
  posts: ['Outside, socks in hand, by the house posts', 'hub', 1, 13.8, -41.4, W, 1, []],
  hub: ['Community Hub', 'hub', 1, 5.4, -32.6, null, 1, story.slice(0, 1)],
  kitchen: ['Dining hall and kitchen', 'kitchen', 1, 8, -25.2, null, 1, story.slice(0, 2)],
  legal: ['Level 3 elevator, to Legal', 'legal', 3, 18.1, -28.5, null, 2, story.slice(0, 3)],
  deck: ['Level 4 elevator, to the roof deck', 'deck', 4, 18.1, -28.5, null, 3, story.slice(0, 4)],
  court: ['Level 2 elevator, to the courtyard', 'court', 2, 18.1, -28.5, null, 3, story.slice(0, 5)],
  foot: ['Level 2, to Foot Care', 'foot', 2, 21.5, -26.5, null, 4, story.slice(0, 6)],
  guests: ['Foot Care guests', 'socks', 2, 28.1, -33.55, null, 4, story],
  passed: ['Mission Passed screen', 'socks', 2, 28.1, -33.55, E, 4, story],
  explore: ['Free exploring after the mission', 'free', 2, 18.1, -28.5, 0, 5, story],
  weave: ['The courtyard weave', 'free', 2, 22.7, -20.2, S, 5, story.filter(p => p !== 'court')],
  showers: ['Showers', 'free', 2, 14.2, -5.6, E, 5, story],
  women: ['Women\u2019s Drop-In door', 'free', 2, 14, -21.6, E, 5, story],
  knitting: ['Knitting Circle', 'free', 3, 16, -28.4, W, 5, story],
  june: ['June, in the caf\u00e9', 'free', 1, 22.6, -30.4, E, 5, story],
  home: ['June\u2019s home tour', 'free', 1, 24.8, -30.4, E, 5, story],
  ...Object.fromEntries(SOCKS.map((s, i) => { const [x, z, r, , o = 1.2] = s.at; return ['sock' + (i + 1), ['Lost sock: ' + s.name, 'van', 1, x + Math.sin(r) * (o + .5), z + Math.cos(r) * (o + .5), r, 0, []]]; })),
};

// the same list as a drop-down: on the free-fly panel, and as a small Debug button everywhere else
export function jumpSelect(title, lines, here) {
  const s = document.createElement('select'), opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }, group = (t, l) => { const g = document.createElement('optgroup'); g.label = t; g.append(...l); return g; }, names = Object.keys(JUMPS).filter(k => k !== 'fly'); s.setAttribute('aria-label', title);
  s.append(opt('', title)); if (here !== 'fly') s.append(opt('fly', JUMPS.fly[0])); s.append(group('Start from', names.filter(k => !k.startsWith('sock')).map(k => opt(k, JUMPS[k][0]))), group('Lost socks', names.filter(k => k.startsWith('sock')).map(k => opt(k, JUMPS[k][0].replace('Lost sock: ', '')))), group('Final scene, line by line', lines.map((l, i) => opt('finale&shot=' + (i + 1), `${i + 1}. ${l.length > 44 ? l.slice(0, 42).trim() + '…' : l}`))));
  s.onchange = () => { if (s.value) location.href = '?debug=' + s.value; }; return s;
}
