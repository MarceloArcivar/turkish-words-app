import { reducedMotion } from '../motion.js';
import { ICONS } from './icons.js';
import { dimStatusBar } from './nav.js';

// Matches .sheet-closing in app.css (design-spec.md §10).
const CLOSE_MS = 220;

const CLOSE_DISTANCE_PX = 120;
const CLOSE_SPEED_PX_PER_MS = 0.5;
// Below this a swipe is indistinguishable from an unsteady tap.
const DRAG_START_PX = 8;

let closeCurrent = null;

// A route change means the screen underneath is gone.
window.addEventListener('hashchange', () => closeCurrent?.());

// iOS lays fixed elements out behind the keyboard. Following the visual
// viewport keeps the main button above it.
function followViewport(dialog) {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  function fit() {
    dialog.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
    dialog.style.setProperty('--visible-height', `${viewport.height}px`);
  }
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  fit();
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}

function enableSwipe(panel, requestClose) {
  let drag = null;

  function start(y, time) {
    drag = { startY: y, lastY: y, lastTime: time, speed: 0, offset: 0 };
    panel.classList.add('sheet-dragging');
  }

  function move(y, time) {
    if (time > drag.lastTime) drag.speed = (y - drag.lastY) / (time - drag.lastTime);
    drag.lastY = y;
    drag.lastTime = time;
    drag.offset = Math.max(0, y - drag.startY);
    panel.style.transform = `translateY(${drag.offset}px)`;
  }

  function end(cancelled) {
    if (!drag) return;
    const { offset, speed } = drag;
    const far = offset > CLOSE_DISTANCE_PX || (offset > DRAG_START_PX && speed > CLOSE_SPEED_PX_PER_MS);
    drag = null;
    panel.classList.remove('sheet-dragging');
    if (cancelled || !far || !requestClose()) panel.style.transform = '';
  }

  const handle = panel.querySelector('.sheet-handle');
  handle.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.target.closest('button')) return;
    handle.setPointerCapture(e.pointerId);
    start(e.clientY, e.timeStamp);
  });
  handle.addEventListener('pointermove', e => {
    if (drag) move(e.clientY, e.timeStamp);
  });
  handle.addEventListener('pointerup', () => end(false));
  handle.addEventListener('pointercancel', () => end(true));

  // Below the handle the same swipe also scrolls, so it only takes over when
  // whatever is under the finger is already at its top. That needs touch
  // events: a pointer swipe is cancelled as soon as iOS decides to scroll.
  const content = panel.querySelector('.sheet-content');
  let touch = null;

  function atTop(target) {
    for (let el = target; el !== panel; el = el.parentElement) {
      if (el.scrollTop > 0) return false;
    }
    return true;
  }

  content.addEventListener('touchstart', e => {
    const { clientX, clientY } = e.touches[0];
    // While typing, a drag is moving the cursor.
    const typing = e.target === document.activeElement && e.target.matches('input, textarea');
    touch = e.touches.length === 1 && !typing && atTop(e.target) ? { x: clientX, y: clientY } : null;
  }, { passive: true });
  content.addEventListener('touchmove', e => {
    const { clientX, clientY } = e.touches[0];
    if (!drag) {
      if (!touch) return;
      const down = clientY - touch.y;
      if (down <= 0 || down < Math.abs(clientX - touch.x)) {
        touch = null;
        return;
      }
      // Claimed from the first downward pixel, or iOS starts its own bounce.
      e.preventDefault();
      if (down < DRAG_START_PX) return;
      start(clientY, e.timeStamp);
      return;
    }
    e.preventDefault();
    move(clientY, e.timeStamp);
  }, { passive: false });
  content.addEventListener('touchend', () => end(false));
  content.addEventListener('touchcancel', () => end(true));
}

/**
 * Opens a bottom sheet over the current screen.
 * @param title heading text
 * @param canClose called when the user tries to dismiss it; false keeps it open
 * @param onClose called once it has closed, however that happened
 * @returns { content, close } `close` skips canClose, for use after saving
 */
export function openSheet({ title, canClose = () => true, onClose = () => {} }) {
  closeCurrent?.();

  const dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  dialog.setAttribute('aria-labelledby', 'sheet-title');
  dialog.innerHTML = `
    <div class="sheet-dim"></div>
    <div class="sheet-panel">
      <div class="sheet-handle">
        <h2 class="sheet-title" id="sheet-title"></h2>
        <button type="button" class="sheet-close" aria-label="Close">${ICONS.cross}</button>
      </div>
      <div class="sheet-content"></div>
    </div>`;
  dialog.querySelector('#sheet-title').textContent = title;
  document.body.append(dialog);

  const panel = dialog.querySelector('.sheet-panel');
  const stopFollowing = followViewport(dialog);

  function close() {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    stopFollowing();
    dimStatusBar(false);
    document.documentElement.classList.remove('sheet-open');
    document.activeElement?.blur();
    panel.style.transform = '';
    // A modal dialog blocks the page behind it. Reopening it as a plain one
    // keeps it visible on its way down while taps already reach that page.
    dialog.close();
    dialog.setAttribute('open', '');
    dialog.inert = true;
    dialog.classList.add('sheet-closing');
    setTimeout(() => dialog.remove(), reducedMotion() ? 0 : CLOSE_MS);
    onClose();
  }

  function requestClose() {
    if (!canClose()) return false;
    close();
    return true;
  }

  closeCurrent = close;
  dialog.querySelector('.sheet-close').addEventListener('click', requestClose);
  dialog.querySelector('.sheet-dim').addEventListener('click', requestClose);
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    requestClose();
  });
  enableSwipe(panel, requestClose);

  document.documentElement.classList.add('sheet-open');
  dimStatusBar(true);
  dialog.showModal();

  return { content: dialog.querySelector('.sheet-content'), close };
}
