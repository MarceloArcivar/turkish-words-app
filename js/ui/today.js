import { listCards, listWords, getMeta } from '../db.js';
import { dueCounts, todayString } from '../scheduler.js';
import { takePasteMessage } from './paste.js';
import { renderStats } from './stats.js';
import { renderWordList, renderDataPanel, requestEditWord } from './words.js';

const BACKLOG_THRESHOLD = 10;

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

// The hero. One button, no journeys — see design-spec.md §6c for why
// Practice stays a text link rather than a second button.
async function todaySectionHtml(notice) {
  const today = todayString();
  const cards = await listCards();
  const meta = await getMeta();
  const counts = dueCounts(cards, today, meta);

  let countsHtml;
  let primaryButtonHtml = '';

  if (counts.due === 0 && counts.newAvailable === 0) {
    const next = findNextDue(cards, today);
    let message = 'Nothing due today.';
    if (next) {
      const diff = daysBetween(today, next.date);
      const word = next.count === 1 ? 'word' : 'words';
      message +=
        diff === 1 ? ` ${next.count} ${word} due tomorrow.` : ` ${next.count} ${word} due in ${diff} days.`;
    }
    countsHtml = `<p class="today-finished">${message}</p>`;
  } else if (counts.due === 0) {
    const word = counts.newAvailable === 1 ? 'word' : 'words';
    countsHtml = `<p class="today-finished">Nothing due today.</p>`;
    primaryButtonHtml = `<a class="btn-primary" href="#/session">Learn ${counts.newAvailable} new ${word}</a>`;
  } else {
    const parts = [`<p class="today-count-line">${counts.due} due</p>`];
    if (counts.due >= BACKLOG_THRESHOLD) {
      parts.push(`<p class="today-count-line today-count-secondary">Big backlog — worth catching up before new words.</p>`);
    } else if (counts.newAvailable > 0) {
      const word = counts.newAvailable === 1 ? 'word' : 'words';
      parts.push(`<p class="today-count-line today-count-secondary">${counts.newAvailable} new ${word} waiting</p>`);
    }
    countsHtml = `<div class="today-counts">${parts.join('')}</div>`;
    primaryButtonHtml = `<a class="btn-primary" href="#/session">Start</a>`;
  }

  return `
    <div class="screen today-screen">
      ${notice ? `<p class="today-message" role="status">${notice}</p>` : ''}
      <h1 class="screen-title">Today</h1>
      ${countsHtml}
      ${primaryButtonHtml}
      <a class="btn-quiet" href="#/practice">Practice</a>
    </div>
  `;
}

export async function renderHome(root) {
  // No onboarding screen (BUILD-SPEC.md §8) — a brand-new, empty database
  // opens straight into the add-word page instead of an empty dashboard.
  const words = await listWords();
  if (words.length === 0) {
    location.hash = '#/add';
    return;
  }

  root.innerHTML = `
    <div class="home-section">${await todaySectionHtml(takePasteMessage())}</div>
    <div class="home-section" id="home-stats"></div>
    <div class="home-section" id="home-words"></div>
    <div class="home-section" id="home-data"></div>
  `;

  // Progress and Words cross-link: a Progress tap filters the Words list
  // (the actual point of the single page). Data mutations (import/erase)
  // need both of them refreshed afterwards.
  const listController = await renderWordList(root.querySelector('#home-words'), {
    onEditRequest: requestEditWord
  });

  async function renderProgress() {
    await renderStats(root.querySelector('#home-stats'), {
      onFilterClick: filter => listController.setFilter(filter)
    });
  }

  await renderProgress();

  await renderDataPanel(root.querySelector('#home-data'), {
    onDataChanged: async () => {
      await Promise.all([listController.reload(), renderProgress()]);
    }
  });
}
