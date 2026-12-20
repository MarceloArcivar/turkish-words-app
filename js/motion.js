// Movement between screens (design-spec.md §10). The animations themselves
// are in app.css, which picks one from data-nav on <html>.

let requested = null;
let active = null;
let latest = 0;
let alreadyAnimated = false;

export function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Opens a route from code.
 * @param kind 'tab' | 'forward' | 'back' | 'grow', or null for no animation
 */
export function go(path, kind) {
  requested = { path, kind };
  location.hash = `#${path}`;
}

// What go() asked for, or `usual` when the route changed through an ordinary
// link or the browser's own Back.
export function kindOfChange(path, usual) {
  const asked = requested;
  const skip = alreadyAnimated;
  requested = null;
  alreadyAnimated = false;
  if (skip) return null;
  return asked?.path === path ? asked.kind : usual;
}

// Waits for the end only to tidy up. A skipped transition rejects, which is
// expected and not an error.
async function tidyAfter(transition) {
  try {
    await Promise.all([transition.ready, transition.finished]);
  } catch {
    // The new screen is already in place.
  }
  if (active !== transition) return;
  active = null;
  delete document.documentElement.dataset.nav;
}

/** Runs `update`, which replaces the screen, with the animation for `kind`. */
export async function changeScreen(kind, update) {
  const turn = ++latest;
  active?.skipTransition();

  // In the background the browser would hold the change back for seconds.
  if (!kind || document.hidden || reducedMotion() || !document.startViewTransition) {
    active = null;
    delete document.documentElement.dataset.nav;
    await update();
    return;
  }

  document.documentElement.dataset.nav = kind;
  // The browser calls back a frame later. By then a newer change may already
  // be on screen, and this one must not replace it.
  const transition = document.startViewTransition(async () => {
    if (turn === latest) await update();
  });
  active = transition;
  tidyAfter(transition);
  await transition.updateCallbackDone;
}

// A touch means the user is done watching: show the finished screen at once.
let interrupted = null;
document.addEventListener('pointerdown', () => {
  interrupted = active;
  active?.skipTransition();
}, true);

// WebKit gives such a tap to <html>, the layer holding the animation, so it
// is passed on to whatever the new screen has at that point.
document.addEventListener('click', async e => {
  const transition = interrupted;
  interrupted = null;
  if (!transition || e.target !== document.documentElement) return;
  await transition.updateCallbackDone;
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('a, button, input, textarea');
  target?.focus({ preventScroll: true });
  target?.click();
}, true);

// iOS animates its own edge swipe. Sliding again would play it twice.
window.addEventListener('popstate', e => {
  alreadyAnimated = Boolean(e.hasUAVisualTransition);
});
