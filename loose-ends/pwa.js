// Only in the copy with a website of its own: installing it, working offline, updating it.
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
// an iPad says it is a Mac, but a Mac has no touch screen
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- the colours an installed copy is given ---------- */

const manifest = document.querySelector('link[rel="manifest"]');
function follow() {
  const name = root.dataset.look === 'dark' ? 'manifest-dark.webmanifest' : 'manifest.webmanifest';
  if (manifest.getAttribute('href') !== name) manifest.setAttribute('href', name);
}
new MutationObserver(follow).observe(root, { attributes: true, attributeFilter: ['data-look'] });
follow();

/* ---------- on an iPhone or iPad, how to keep it ---------- */

if (ios && !standalone()) {
  const item = el('<button type="button" id="install-open">Add to Home Screen</button>');
  $('links').before(item);
  const sheet = el(`<div class="sheet" id="install" hidden role="dialog" aria-modal="true" aria-labelledby="install-title">
    <div class="card">
      <h2 id="install-title">Add to Home Screen</h2>
      <ol>
        <li>Tap <b>Share</b> <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg> in your browser. It may be tucked inside <b>···</b>.</li>
        <li>Choose <b>Add to Home Screen</b>.</li>
        <li>Leave <b>Open as Web App</b> on, then tap <b>Add</b>.</li>
      </ol>
      <p>Progress in the Home Screen app is kept separately from the browser.</p>
      <button type="button" class="primary">Got it</button>
    </div>
  </div>`);
  document.body.append(sheet);
  const done = sheet.querySelector('button');
  const close = () => { sheet.hidden = true; };
  item.addEventListener('click', () => { $('menu-close').click(); sheet.hidden = false; done.focus(); });
  done.addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}

/* ---------- offline, and new versions ---------- */

const EVERY = 10 * 60 * 1000;
const sw = navigator.serviceWorker;
if (sw) {
  const build = el('<p id="build"></p>');
  $('menu').querySelector('.card').append(build);

  let controlled = !!sw.controller; // false on a first visit: nothing to announce or reload for
  let touched = false, asked = false, unbidden = false, reloaded = false, checked = 0, registration = null;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { capture: true, once: true });

  /** The new version has taken over: start again on it, unless that would interrupt play nobody agreed to. */
  const reload = () => {
    if (reloaded) return;
    if (unbidden && touched) return offer();
    reloaded = true;
    dispatchEvent(new Event('looseends:save'));
    location.reload();
  };
  const update = (byItself) => {
    unbidden = byItself;
    asked = true;
    dispatchEvent(new Event('looseends:save'));
    nudge(0);
  };
  // asking once is not always enough: a browser can sit on it while the old worker is busy, so ask again
  function nudge(times) {
    const waiting = registration?.waiting;
    if (!waiting) return reload(); // it has already taken over
    waiting.postMessage({ type: 'skip' });
    if (times < 40) setTimeout(() => { if (!reloaded) nudge(times + 1); }, 1000);
  }

  function offer() {
    if ($('update')) return;
    const note = el('<div id="update" role="status"><p>A new version is ready</p><button type="button" class="primary">Update</button><button type="button">Later</button></div>');
    const [yes, later] = note.querySelectorAll('button');
    yes.addEventListener('click', () => { yes.disabled = later.disabled = true; update(false); });
    later.addEventListener('click', () => note.remove());
    document.body.append(note);
  }

  async function describe() {
    const worker = sw.controller || registration?.active;
    if (!worker) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      build.textContent = `Version ${data.version}${data.complete ? ' · Works offline' : ''}`;
    };
    worker.postMessage({ type: 'version' }, [channel.port2]);
  }
  $('menu-open').addEventListener('click', describe);

  sw.addEventListener('controllerchange', () => {
    if (asked) return reload();
    if (controlled) offer(); // another window of the game updated it
    controlled = true;
    describe();
  });

  const watch = (worker) => worker?.addEventListener('statechange', () => {
    // with nothing in control yet this is the first install, not a new version
    if (worker.state === 'installed' && sw.controller) offer();
  });

  function check() {
    if (!registration || Date.now() - checked < EVERY) return;
    checked = Date.now();
    registration.update().catch(() => { checked = 0; }); // offline: try again next time
  }

  sw.register('sw.js', { updateViaCache: 'none' }).then((r) => {
    registration = r;
    r.addEventListener('updatefound', () => watch(r.installing));
    if (r.waiting && sw.controller) {
      // one that was waiting when the game opened goes straight on, unless play has begun
      if (touched) offer();
      // a moment for this page to finish loading: asked at once, a browser can sit on it for half a minute
      else setTimeout(() => { if (touched) offer(); else update(true); }, 2000);
    } else watch(r.installing);
    sw.ready.then(describe);
    check();
  }).catch(() => { /* no offline copy this time */ });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  addEventListener('online', check);

  navigator.storage?.persist?.().catch(() => {});
}
