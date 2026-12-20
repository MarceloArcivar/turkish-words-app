// The full-page routes (add, edit, paste) can be opened from any tab and
// should close back to the one they came from. app.js records it here.
let currentTab = '/today';

export function rememberTab(path) {
  currentTab = path;
}

export function returnToTab() {
  location.hash = `#${currentTab}`;
}

// Colours the iPhone status bar to match whatever sits beneath it.
export function setStatusBarColor(token) {
  const color = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  document.querySelector('meta[name="theme-color"]').content = color;
}
