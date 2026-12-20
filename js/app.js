import { todayString } from './scheduler.js';
import { rememberTab } from './ui/nav.js';
import { renderToday } from './ui/today.js';
import { renderSession, renderPractice } from './ui/review.js';
import { renderAddWordPage, renderWords } from './ui/words.js';
import { renderPastePage } from './ui/paste.js';
import { renderProgress } from './ui/stats.js';

const root = document.getElementById('app');
const tabBar = document.getElementById('tab-bar');
const themeColor = document.querySelector('meta[name="theme-color"]');

// Session, practice, add and paste are deliberately full-page and free of
// navigation (design-spec.md §6), so only the tabs show the tab bar.
const tabs = {
  '/today': renderToday,
  '/words': renderWords,
  '/progress': renderProgress
};

const pages = {
  '/session': renderSession,
  '/practice': renderPractice,
  '/add': renderAddWordPage,
  '/paste': renderPastePage
};

let renderedDay = '';

// An unknown hash (e.g. a stale bookmark) falls back to Today.
function currentPath() {
  const path = location.hash.replace(/^#/, '');
  return tabs[path] || pages[path] ? path : '/today';
}

function showChrome(path) {
  const isTab = Boolean(tabs[path]);
  if (isTab) rememberTab(path);
  tabBar.hidden = !isTab;
  document.body.dataset.route = path.slice(1);
  document.body.classList.toggle('has-tab-bar', isTab);
  tabBar.querySelectorAll('[data-tab]').forEach(link => {
    if (link.dataset.tab === path) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  // Colours the iPhone status bar, so Today's cobalt reaches the top edge
  // while its clock stays readable on the paper screens.
  const token = path === '/today' ? '--cobalt' : '--paper';
  themeColor.content = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

async function render() {
  const path = currentPath();
  renderedDay = todayString();
  showChrome(path);

  // A fresh element per render: if a slow render finishes after the next one
  // has started, it writes into a detached node instead of the new screen.
  const view = document.createElement('div');
  root.replaceChildren(view);
  window.scrollTo(0, 0);
  await (tabs[path] || pages[path])(view);
}

document.getElementById('tab-add').addEventListener('click', () => {
  location.hash = '#/add';
});

// An installed app stays in memory overnight; without this it would reopen
// on yesterday's date and counts.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || currentPath() !== '/today' || renderedDay === todayString()) return;
  render();
});

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}
