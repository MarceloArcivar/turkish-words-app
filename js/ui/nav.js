// The add sheet closes onto whichever tab is open, so any of them may have to
// say what was added. The message is shown once.
let pendingMessage = '';

export function leaveMessage(message) {
  pendingMessage = message;
}

export function takeMessageHtml() {
  const message = pendingMessage;
  pendingMessage = '';
  return message ? `<p class="saved-message" role="status">${message}</p>` : '';
}

let statusBarToken = '--cobalt';
let dimmed = false;

function tokenValue(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function channels(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

// The page's own dimming layer cannot cover the status bar, so the same mix
// is worked out here.
function paintStatusBar() {
  let color = tokenValue(statusBarToken);
  if (dimmed) {
    const amount = Number(tokenValue('--dim-strength'));
    const dim = channels(tokenValue('--dim'));
    const mixed = channels(color).map((c, i) => Math.round(c + (dim[i] - c) * amount));
    color = `rgb(${mixed.join(', ')})`;
  }
  document.querySelector('meta[name="theme-color"]').content = color;
}

// Colours the iPhone status bar to match whatever sits beneath it.
export function setStatusBarColor(token) {
  statusBarToken = token;
  paintStatusBar();
}

export function dimStatusBar(on) {
  dimmed = on;
  paintStatusBar();
}
