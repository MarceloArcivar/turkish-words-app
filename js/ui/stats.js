import { listCards, listWords } from '../db.js';
import { LEVEL_RETIRED } from '../scheduler.js';
import { BOXES, countBoxes, isSlipping } from '../wordstats.js';
import { groupCardsByWord } from './format.js';
import { renderDataPanel, requestWordFilter } from './words.js';

// Five Leitner slots (tappable), a plain summary line, and two extra
// filters. Each one opens Words with that filter on.
async function renderStats(root) {
  const [cards, words] = await Promise.all([listCards(), listWords()]);
  const cardsByWord = groupCardsByWord(cards);
  const { boxes, done } = countBoxes(words, cardsByWord);
  const maxBox = Math.max(1, ...BOXES.map(b => boxes[b]));
  const strugglingCount = words.filter(w => isSlipping(cardsByWord.get(w.id))).length;
  const retiredCount = cards.filter(c => c.level === LEVEL_RETIRED).length;

  root.innerHTML = `
    <div class="level-bars">
      ${BOXES.map(b => `<button type="button" class="level-bar" data-filter-level="${b}" aria-label="Box ${b}, ${boxes[b]} words" style="height:${Math.round((boxes[b] / maxBox) * 100)}%"></button>`).join('')}
    </div>
    <div class="level-bar-labels" aria-hidden="true">
      ${BOXES.map(b => `<span>${boxes[b]}</span>`).join('')}
    </div>

    <p class="progress-summary">${done} mastered &middot; ${retiredCount} retired &middot; ${words.length} words</p>

    <div class="progress-filters">
      <button type="button" class="level-tab" data-filter-mastered>Mastered (${done})</button>
      <button type="button" class="level-tab" data-filter-struggling>Struggling (${strugglingCount})</button>
    </div>
  `;

  function openWords(filter) {
    requestWordFilter(filter);
    location.hash = '#/words';
  }

  root.querySelectorAll('[data-filter-level]').forEach(btn => {
    btn.addEventListener('click', () => openWords({ type: 'level', level: Number(btn.dataset.filterLevel) }));
  });
  root.querySelector('[data-filter-mastered]').addEventListener('click', () => openWords({ type: 'mastered' }));
  root.querySelector('[data-filter-struggling]').addEventListener('click', () => openWords({ type: 'struggling' }));
}

export async function renderProgress(root) {
  root.innerHTML = `
    <h1 class="page-title">Progress</h1>
    <div id="progress-stats"></div>
    <div id="progress-data"></div>
  `;
  const stats = root.querySelector('#progress-stats');
  await renderStats(stats);
  await renderDataPanel(root.querySelector('#progress-data'), { onDataChanged: () => renderStats(stats) });
}
