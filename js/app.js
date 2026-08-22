import { renderToday } from './ui/today.js';
import { renderAddEdit } from './ui/words.js';
import { renderSession, renderPractice } from './ui/review.js';
import { renderStats } from './ui/stats.js';
import { listWords } from './db.js';

const root = document.getElementById('app');
const nav = document.getElementById('nav');

const routes = {
  '/today': renderToday,
  '/words': renderAddEdit,
  '/session': renderSession,
  '/practice': renderPractice,
  '/stats': renderStats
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
  // No onboarding screen (BUILD-SPEC.md §8) — a brand-new, empty database
  // lands straight on Add word instead of an empty Today. Only applies when
  // no route was requested at all; explicit navigation is never overridden.
  if (location.hash === '') {
    const words = await listWords();
    if (words.length === 0) {
      location.hash = '#/words';
      return;
    }
  }

  const path = currentPath();
  updateNavActive(path);
  // The session and practice screens are deliberately free of navigation and
  // distractions (design-spec.md §6): nothing on them but the question,
  // count and box.
  nav.hidden = path === '/session' || path === '/practice';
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
