import { listCards, listWords } from '../db.js';
import { LEVEL_MASTERED } from '../scheduler.js';
import { groupCardsByWord } from './format.js';

const STRUGGLING_WRONG_THRESHOLD = 3;
const STRUGGLING_MAX_LEVEL = 2;

function isStruggling(cards) {
  return [cards.tr_to_en, cards.en_to_tr].some(
    c => c && (c.wrong_count || 0) >= STRUGGLING_WRONG_THRESHOLD && c.level <= STRUGGLING_MAX_LEVEL
  );
}

function isMastered(cards) {
  return [cards.tr_to_en, cards.en_to_tr].some(c => c && c.level >= LEVEL_MASTERED);
}

// Progress: five Leitner slots (levels 1-5, tappable), a plain summary line,
// and two extra word-level filters in the same row. Every one of these
// filters feeds the same Words-list filter via onFilterClick — that
// cross-link, not the page layout itself, is the point of the redesign.
export async function renderStats(root, { onFilterClick } = {}) {
  const [cards, words] = await Promise.all([listCards(), listWords()]);
  const cardsByWord = groupCardsByWord(cards);

  const levels = [1, 2, 3, 4, 5];
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  cards.forEach(c => {
    if (dist[c.level] !== undefined) dist[c.level]++;
  });
  const maxLevel = Math.max(1, ...levels.map(l => dist[l]));

  let masteredCount = 0;
  let strugglingCount = 0;
  let retiredCount = 0;
  words.forEach(w => {
    const wordCards = cardsByWord.get(w.id) || {};
    if (isMastered(wordCards)) masteredCount++;
    if (isStruggling(wordCards)) strugglingCount++;
  });
  cards.forEach(c => {
    if (c.level === 7) retiredCount++;
  });

  root.innerHTML = `
    <div class="screen">
      <h2 class="screen-title-sm">Progress</h2>

      <div class="level-bars">
        ${levels.map(l => `<button type="button" class="level-bar" data-filter-level="${l}" style="height:${Math.round((dist[l] / maxLevel) * 100)}%"></button>`).join('')}
      </div>
      <div class="level-bar-labels">
        ${levels.map(l => `<span>${dist[l]}</span>`).join('')}
      </div>

      <p class="progress-summary">${masteredCount} mastered &middot; ${retiredCount} retired &middot; ${words.length} words</p>

      <div class="progress-filters">
        <button type="button" class="level-tab" data-filter-mastered>Mastered (${masteredCount})</button>
        <button type="button" class="level-tab" data-filter-struggling>Struggling (${strugglingCount})</button>
      </div>
    </div>
  `;

  if (onFilterClick) {
    root.querySelectorAll('[data-filter-level]').forEach(btn => {
      btn.addEventListener('click', () => onFilterClick({ type: 'level', level: Number(btn.dataset.filterLevel) }));
    });
    root.querySelector('[data-filter-mastered]').addEventListener('click', () => onFilterClick({ type: 'mastered' }));
    root.querySelector('[data-filter-struggling]').addEventListener('click', () => onFilterClick({ type: 'struggling' }));
  }
}
