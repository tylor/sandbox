/** The one place a file leaves the page. Resolves true if it was handed over,
 *  false if it could not be, and 'cancelled' if the person thought better of it. */
export async function saveFile(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  try {
    // a hosting page may offer its own downloads; a plain website skips straight past
    const host = window.claude?.use ? await window.claude.use('downloads') : null;
    if (host) {
      await host.save({ filename: name, data: blob });
      return true;
    }
  } catch (err) {
    console.warn('download refused', err);
    return false;
  }
  // on an iPhone or iPad the share sheet is the way to keep a file: a download is unreliable from the Home Screen
  if (onIOS()) {
    const shared = await share(name, blob);
    if (shared !== null) return shared;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

// an iPad says it is a Mac, but a Mac has no touch screen
const onIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** true or 'cancelled' once the share sheet has had it; null if it cannot be shared at all. */
async function share(name, blob) {
  let what;
  try {
    what = { files: [new File([blob], name, { type: blob.type })] };
    if (!navigator.canShare?.(what)) return null;
  } catch {
    return null;
  }
  const go = async () => {
    try {
      await navigator.share(what);
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
      if (err.name === 'NotAllowedError') return 'tap';
      console.warn('share failed', err);
      return null;
    }
  };
  const first = await go();
  if (first !== 'tap') return first;
  // making the file outlasted the tap that asked for it: one more tap, and it goes
  return new Promise((done) => {
    const box = document.createElement('dialog');
    box.className = 'card ready';
    box.innerHTML = '<h2>Ready to save</h2><button type="button" class="primary">Save</button><button type="button">Not now</button>';
    const [yes, no] = box.querySelectorAll('button');
    let settled = false;
    const end = (result) => {
      if (settled) return;
      settled = true;
      box.remove();
      done(result);
    };
    yes.addEventListener('click', async () => {
      const result = await go(); // straight from the tap
      box.close();
      end(result === 'tap' ? false : result);
    });
    no.addEventListener('click', () => { box.close(); end('cancelled'); });
    box.addEventListener('close', () => end('cancelled'));
    document.body.append(box);
    box.showModal();
  });
}
