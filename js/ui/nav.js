// The full-page routes (add, edit, paste) can be opened from any tab and
// should close back to the one they came from. app.js records it here.
let currentTab = '/today';

export function rememberTab(path) {
  currentTab = path;
}

export function returnToTab() {
  location.hash = `#${currentTab}`;
}
