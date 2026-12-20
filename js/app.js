import { renderHome } from './ui/today.js';
import { renderSession, renderPractice } from './ui/review.js';
import { renderAddWordPage } from './ui/words.js';
import { renderPastePage } from './ui/paste.js';

const root = document.getElementById('app');
const header = document.getElementById('app-header');
const quickAddBtn = document.getElementById('quick-add');

const routes = {
  '/today': renderHome,
  '/session': renderSession,
  '/practice': renderPractice,
  '/add': renderAddWordPage,
  '/paste': renderPastePage
};

function currentPath() {
  return location.hash.replace(/^#/, '') || '/today';
}

async function render() {
  const path = currentPath();
  const handler = routes[path] || renderHome;
  // Session, practice, add-word and paste are deliberately full-page and free of
  // navigation (design-spec.md §6) — the header only makes sense on the
  // combined page. An unknown hash (e.g. a stale bookmark to a route that
  // no longer exists) falls back to renderHome, so it must show the header
  // too — keying this off the resolved handler, not the raw path string.
  header.hidden = handler !== renderHome;
  await handler(root);
}

quickAddBtn.addEventListener('click', () => {
  location.hash = '#/add';
});

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}
