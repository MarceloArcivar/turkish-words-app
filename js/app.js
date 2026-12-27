import { changeScreen, kindOfChange } from './motion.js';
import { todayString } from './scheduler.js';
import { openClassListSheet, openNewWordSheet } from './ui/addsheet.js';
import { leaveMessage, setStatusBarColor } from './ui/nav.js';
import { renderToday } from './ui/today.js';
import { renderSession, renderPractice } from './ui/review.js';
import { renderWords } from './ui/words.js';
import { renderProgress } from './ui/stats.js';
import { onSyncedData, requestSync, startSync } from './sync.js';

const root = document.getElementById('app');
const tabBar = document.getElementById('tab-bar');
const addWordButton = document.getElementById('add-word');

// Session and practice are deliberately full-page and free of navigation
// (design-spec.md §6), so only the tabs show the tab bar.
const tabs = {
  '/today': renderToday,
  '/words': renderWords,
  '/progress': renderProgress
};

const pages = {
  '/session': renderSession,
  '/practice': renderPractice
};

// Not screens: these open a sheet over a tab.
const sheetModes = {
  '/add': openNewWord,
  '/paste': openClassList
};

let renderedDay = '';
let renderedPath = '';
let currentTab = '/today';

// An unknown hash (e.g. a stale bookmark) falls back to Today.
function pathFromHash() {
  const path = location.hash.replace(/^#/, '');
  return tabs[path] || pages[path] || sheetModes[path] ? path : '/today';
}

function showChrome(path) {
  const isTab = Boolean(tabs[path]);
  if (isTab) currentTab = path;
  tabBar.hidden = !isTab;
  addWordButton.hidden = path !== '/today';
  document.body.dataset.route = path.slice(1);
  document.body.classList.toggle('has-tab-bar', isTab);
  tabBar.querySelectorAll('[data-tab]').forEach(link => {
    if (link.dataset.tab === path) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  // Today's cobalt reaches the top edge, while the clock stays readable on
  // the paper screens. Review takes over from here as its ground changes.
  setStatusBarColor(path === '/today' ? '--cobalt' : '--paper');
}

async function render(path) {
  renderedDay = todayString();
  renderedPath = path;
  showChrome(path);

  // A fresh element per render: if a slow render finishes after the next one
  // has started, it writes into a detached node instead of the new screen.
  const view = document.createElement('div');
  root.replaceChildren(view);
  window.scrollTo(0, 0);
  await (tabs[path] || pages[path])(view);
}

async function openClassList() {
  await openClassListSheet({
    onSaved: message => {
      leaveMessage(message);
      render(currentTab);
    }
  });
}

function openNewWord() {
  openNewWordSheet({
    onClose: added => {
      // A route change closes the sheet too, and draws its own screen.
      if (added > 0 && location.hash === `#${currentTab}`) render(currentTab);
    }
  });
}

// How a link or the browser's Back moves between two screens.
function usualKind(from, to) {
  if (!from || from === to) return null;
  if (pages[to]) return to === '/session' && from === '/today' ? 'grow' : 'forward';
  return pages[from] ? 'back' : 'tab';
}

async function route() {
  const path = pathFromHash();
  const kind = kindOfChange(path, usualKind(renderedPath, path));
  if (!sheetModes[path]) {
    // A sheet still on its way down would be frozen into the old screen.
    const sheetClosing = document.querySelector('.sheet');
    await changeScreen(sheetClosing ? null : kind, () => render(path));
    return;
  }
  // Put the tab's own address back, so closing the sheet leaves nothing to
  // undo. replaceState does not fire hashchange.
  history.replaceState(null, '', `#${currentTab}`);
  if (renderedPath !== currentTab) await render(currentTab);
  await sheetModes[path]();
}

document.getElementById('tab-class-list').addEventListener('click', openClassList);
// Called straight from the tap, so the Turkish field gets the keyboard.
addWordButton.addEventListener('click', openNewWord);

// An installed app stays in memory overnight; without this it would reopen
// on yesterday's date and counts.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || renderedPath !== '/today' || renderedDay === todayString()) return;
  render('/today');
});

// Sync triggers. None is awaited, and sync does nothing while signed out.
// The fourth trigger, a few seconds after your own edits, lives in sync.js.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) requestSync();
});
window.addEventListener('online', requestSync);
window.addEventListener('offline', requestSync);

// Words pulled from another device show up on the tab you're looking at,
// but never by tearing down a review, an open sheet or a field you're in.
onSyncedData(async () => {
  if (!tabs[renderedPath] || document.querySelector('.sheet')) return;
  if (root.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
  const scrollY = window.scrollY;
  await render(renderedPath);
  window.scrollTo(0, scrollY);
});

window.addEventListener('hashchange', route);
// Sync starts only once the first screen is up, so it never delays it.
(async () => {
  await route();
  startSync();
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}
