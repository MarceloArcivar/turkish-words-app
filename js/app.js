import { renderHome } from './ui/today.js';
import { renderSession, renderPractice } from './ui/review.js';
import { renderAddWordPage } from './ui/words.js';

const root = document.getElementById('app');
const header = document.getElementById('app-header');
const quickAddBtn = document.getElementById('quick-add');

const routes = {
  '/today': renderHome,
  '/session': renderSession,
  '/practice': renderPractice,
  '/add': renderAddWordPage
};

function currentPath() {
  return location.hash.replace(/^#/, '') || '/today';
}

async function render() {
  const path = currentPath();
  const handler = routes[path] || renderHome;
  // Session, practice and add-word are deliberately full-page and free of
  // navigation (design-spec.md §6) — the header only makes sense on the
  // combined page.
  header.hidden = path !== '/today';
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
