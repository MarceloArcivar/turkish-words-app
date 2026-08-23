import { renderHome } from './ui/today.js';
import { renderSession, renderPractice } from './ui/review.js';

const root = document.getElementById('app');

const routes = {
  '/today': renderHome,
  '/session': renderSession,
  '/practice': renderPractice
};

function currentPath() {
  return location.hash.replace(/^#/, '') || '/today';
}

async function render() {
  const path = currentPath();
  const handler = routes[path] || renderHome;
  await handler(root);
}

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js');
  });
}
