import { renderToday } from './ui/today.js';
import { renderAddEdit } from './ui/words.js';
import { renderSession } from './ui/review.js';

const root = document.getElementById('app');
const nav = document.getElementById('nav');

const routes = {
  '/today': renderToday,
  '/words': renderAddEdit,
  '/session': renderSession
};

function currentPath() {
  return location.hash.replace(/^#/, '') || '/today';
}

function updateNavActive(path) {
  nav.querySelectorAll('a').forEach(a => {
    a.classList.toggle('active', a.getAttribute('href') === `#${path}`);
  });
}

async function render() {
  const path = currentPath();
  updateNavActive(path);
  // The session screen is deliberately free of navigation and distractions
  // (design-spec.md §6): nothing on it but the question, count and box.
  nav.hidden = path === '/session';
  const handler = routes[path];
  if (handler) {
    await handler(root);
  } else {
    root.innerHTML = `<div class="screen"><p class="today-finished">Not built yet.</p></div>`;
  }
}

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}
