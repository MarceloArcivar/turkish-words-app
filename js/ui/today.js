import { listCards, getMeta } from '../db.js';
import { dueCounts, todayString } from '../scheduler.js';

function daysBetween(today, dateStr) {
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = dateStr.split('-').map(Number);
  const a = new Date(y1, m1 - 1, d1);
  const b = new Date(y2, m2 - 1, d2);
  return Math.round((b - a) / 86400000);
}

function findNextDue(cards, today) {
  const future = cards.filter(c => c.level >= 1 && c.level <= 6 && c.due_at && c.due_at > today);
  if (future.length === 0) return null;
  const date = future.reduce((min, c) => (c.due_at < min ? c.due_at : min), future[0].due_at);
  const count = future.filter(c => c.due_at === date).length;
  return { date, count };
}

export async function renderToday(root) {
  const today = todayString();
  const cards = await listCards();
  const meta = await getMeta();
  const counts = dueCounts(cards, today, meta);

  if (counts.due === 0 && counts.newAvailable === 0) {
    const next = findNextDue(cards, today);
    let message = 'Nothing due today.';
    if (next) {
      const diff = daysBetween(today, next.date);
      const word = next.count === 1 ? 'word' : 'words';
      message +=
        diff === 1 ? ` ${next.count} ${word} due tomorrow.` : ` ${next.count} ${word} due in ${diff} days.`;
    }
    root.innerHTML = `
      <div class="screen today-screen">
        <h1 class="screen-title">Today</h1>
        <p class="today-finished">${message}</p>
        <a class="btn-primary" href="#/words">Add words</a>
        <a class="btn-quiet" href="#/practice">Practice</a>
      </div>
    `;
    return;
  }

  const parts = [];
  if (counts.due > 0) parts.push(`<p class="today-count-line">${counts.due} due</p>`);
  if (counts.newAvailable > 0) {
    const word = counts.newAvailable === 1 ? 'word' : 'words';
    parts.push(`<p class="today-count-line today-count-secondary">${counts.newAvailable} new ${word} waiting</p>`);
  }

  root.innerHTML = `
    <div class="screen today-screen">
      <h1 class="screen-title">Today</h1>
      <div class="today-counts">${parts.join('')}</div>
      <a class="btn-primary" href="#/session">Start session</a>
      <a class="btn-quiet" href="#/practice">Practice</a>
    </div>
  `;
}
