import { listCards, listWords } from '../db.js';
import { todayString } from '../scheduler.js';
import { BOXES, classTotals, countBoxes, masteredInMonth } from '../wordstats.js';
import { classLabel, formatMonth, groupCardsByWord, plural } from './format.js';
import { takeMessageHtml } from './nav.js';
import { renderDataPanel, requestWordFilter } from './words.js';

function masteredHtml(done, thisMonth, today) {
  return `
    <section class="mastered-total">
      <p class="mastered-total-count"><b>${done}</b>${done === 1 ? 'word' : 'words'} mastered</p>
      ${thisMonth > 0 ? `<p class="mastered-total-month">+${thisMonth} in ${formatMonth(today)}</p>` : ''}
    </section>`;
}

// Bars are measured against the fullest box, not the whole list: the question
// is where the words are piling up.
function boxesHtml(boxes) {
  const fullest = Math.max(1, ...BOXES.map(b => boxes[b]));
  return `
    <section class="progress-section">
      <div class="section-head">
        <h2 class="section-title">Box by box</h2>
        <p class="section-meta">Tap a box to see its words</p>
      </div>
      <ul class="box-bars">
        ${BOXES.map(b => `
          <li>
            <a class="box-bar" href="#/words" data-box="${b}" aria-label="Box ${b}, ${plural(boxes[b], 'word')}">
              <span>Box ${b}</span>
              <span class="box-bar-track"><span class="box-bar-fill box-bar-fill-${b}" style="width:${(boxes[b] / fullest) * 100}%"></span></span>
              <b>${boxes[b]}</b>
            </a>
          </li>`).join('')}
      </ul>
    </section>`;
}

function classesHtml(classes, today) {
  if (classes.length === 0) return '';
  return `
    <section class="progress-section">
      <h2 class="section-title">Your classes</h2>
      <ul class="class-rows">
        ${classes.map(c => `
          <li class="class-row">
            <p><b>${classLabel(c.date, today)}</b>${plural(c.count, 'word')} · ${c.mastered} mastered</p>
            <span class="class-strip" aria-hidden="true">${'<i class="on"></i>'.repeat(c.mastered)}${'<i></i>'.repeat(c.count - c.mastered)}</span>
          </li>`).join('')}
      </ul>
    </section>`;
}

async function renderStats(root) {
  const today = todayString();
  const [cards, words] = await Promise.all([listCards(), listWords()]);
  const cardsByWord = groupCardsByWord(cards);
  const { boxes, done } = countBoxes(words, cardsByWord);

  root.innerHTML =
    masteredHtml(done, masteredInMonth(words, cardsByWord, today), today) +
    boxesHtml(boxes) +
    classesHtml(classTotals(words, cardsByWord), today);

  root.querySelectorAll('[data-box]').forEach(link => {
    link.addEventListener('click', () => requestWordFilter({ type: 'level', level: Number(link.dataset.box) }));
  });
}

export async function renderProgress(root) {
  root.innerHTML = `
    ${takeMessageHtml()}
    <h1 class="page-title">Progress</h1>
    <div id="progress-stats"></div>
    <div id="progress-data"></div>
  `;
  const stats = root.querySelector('#progress-stats');
  await renderStats(stats);
  await renderDataPanel(root.querySelector('#progress-data'), { onDataChanged: () => renderStats(stats) });
}
