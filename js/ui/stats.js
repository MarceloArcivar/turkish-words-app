import { getMeta, listCards, listWords, setMetaValue } from '../db.js';
import { DEFAULTS, earliestMastery, todayString, weekForecast } from '../scheduler.js';
import {
  addedBetween,
  classTotals,
  currentStreak,
  isSlipping,
  masteredInMonth,
  monthPart,
  reviewHint,
  wordProgress
} from '../wordstats.js';
import {
  classLabel,
  escapeHtml,
  firstAlt,
  formatLongDate,
  formatMonth,
  formatWeekday,
  groupCardsByWord,
  plural
} from './format.js';
import { ICONS } from './icons.js';
import { takeMessageHtml } from './nav.js';
import { renderDataPanel, requestWordFilter } from './words.js';

const CLASSES_SHOWN = 3;
const SLIPPING_SHOWN = 5;
// Pixels. A day with nothing due still shows a sliver, so the week reads as
// seven days.
const BAR_MAX = 88;
const BAR_MIN = 6;

function weekHtml(week, streak) {
  const due = week[0].count;
  const tallest = Math.max(1, ...week.map(d => d.count));
  return `
    <section class="week-card" aria-labelledby="week-title">
      <div class="week-head">
        <h2 class="week-title" id="week-title">This week's reviews</h2>
        ${streak >= 2 ? `<p class="week-streak">${streak}-day streak</p>` : ''}
      </div>
      <p class="week-total"><b>${due}</b>today</p>
      <ol class="week-bars">
        ${week.map((d, i) => `
          <li class="week-day${i === 0 ? ' week-today' : ''}">
            <span class="week-plot" aria-hidden="true">
              <span class="week-count">${d.count}</span>
              <span class="week-bar" style="height:${Math.max(BAR_MIN, Math.round((d.count / tallest) * BAR_MAX))}px"></span>
            </span>
            <span class="week-label" aria-hidden="true">${formatWeekday(d.date)}</span>
            <span class="visually-hidden">${i === 0 ? 'Today' : formatLongDate(d.date)}: ${plural(d.count, 'card')}</span>
          </li>`).join('')}
      </ol>
      ${due > 0
        ? `<a class="home-start week-start" href="#/session">Review today's ${due}${ICONS.arrow}</a>`
        : '<p class="week-done">All done for today</p>'}
    </section>`;
}

function hintHtml(hint) {
  return hint ? `<p class="progress-hint">${hint}</p>` : '';
}

function milestoneHtml(progress, firstMastery, thisMonth, today) {
  if (progress.mastered > 0) {
    const month = thisMonth > 0 ? ` · +${thisMonth} in ${formatMonth(today)}` : '';
    return `<p class="words-milestone">${ICONS.flag}<span>${progress.mastered} mastered${month}</span></p>`;
  }
  if (!firstMastery) return '';
  const when = `${monthPart(firstMastery)} ${formatMonth(firstMastery)}`;
  return `
    <p class="words-milestone">${ICONS.flag}<span aria-hidden="true">First mastered word: ${when}</span><span class="visually-hidden">First mastered word: ${formatLongDate(firstMastery)} at the earliest</span></p>`;
}

function wordsHtml(progress, milestone) {
  const { total, learning, known, mastered, notMet, started } = progress;
  const segment = (count, kind) => (count > 0 ? `<span class="words-seg words-seg-${kind}" style="flex-grow:${count}"></span>` : '');
  const parts = [['Learning', learning], ['Known', known], ['Mastered', mastered], ['Not met yet', notMet]];
  return `
    <section class="words-card" aria-labelledby="words-title">
      <div class="section-head">
        <h2 class="section-title" id="words-title">Your ${plural(total, 'word')}</h2>
        <p class="section-meta">${started} started</p>
      </div>
      <div class="words-bar" role="img" aria-label="${parts.map(([l, n]) => `${l} ${n}`).join(', ')}">
        ${segment(mastered, 'mastered')}${segment(known, 'known')}${segment(learning, 'learning')}${segment(notMet, 'new')}
      </div>
      <p class="words-split" aria-hidden="true">${parts.map(([l, n]) => `<span>${l}\u00a0${n}</span>`).join(' · ')}</p>
      ${milestone}
    </section>`;
}

function slippingHtml(slipping) {
  if (slipping.length === 0) return '';
  return `
    <section class="progress-section" aria-labelledby="slipping-title">
      <div class="section-head">
        <h2 class="section-title" id="slipping-title">Keep slipping</h2>
        <a class="section-link" id="slipping-all" href="#/words">See all</a>
      </div>
      <ul class="slip-rows">
        ${slipping.slice(0, SLIPPING_SHOWN).map(w => `
          <li class="slip-row">
            <b lang="tr">${escapeHtml(firstAlt(w.tr))}</b>
            <span>${escapeHtml(firstAlt(w.en))}</span>
          </li>`).join('')}
      </ul>
    </section>`;
}

function classesHtml(classes, addedThisMonth, today) {
  if (classes.length === 0) return '';
  const extra = classes.length > CLASSES_SHOWN;
  return `
    <section class="progress-section" aria-labelledby="classes-title">
      <div class="section-head">
        <h2 class="section-title" id="classes-title">Your classes</h2>
        ${extra ? `<button type="button" class="section-link" id="classes-toggle" aria-expanded="false" aria-controls="class-rows">Show all</button>` : ''}
      </div>
      ${addedThisMonth > 0 ? `<p class="section-meta classes-added">+${plural(addedThisMonth, 'word')} in ${formatMonth(today)}</p>` : ''}
      <ul class="class-rows" id="class-rows">
        ${classes.map((c, i) => {
          const percent = Math.round((c.started / c.count) * 100);
          return `
          <li${i >= CLASSES_SHOWN ? ' hidden' : ''}>
            <a class="class-row" href="#/words" data-tag="${escapeHtml(c.tag)}">
              <span class="class-row-text">
                <b>${classLabel(c.date, today)}</b>
                <span>${plural(c.count, 'word')} · ${c.started} started</span>
              </span>
              <span class="class-meter" aria-hidden="true"><span style="width:${percent}%"></span></span>
              <span class="class-percent">${percent}%</span>
            </a>
          </li>`;
        }).join('')}
      </ul>
    </section>`;
}

function emptyHtml() {
  return `
    <section class="words-card progress-empty">
      <h2 class="section-title">No words yet</h2>
      <p class="section-meta">Add a class list and your week and progress show up here.</p>
      <a class="btn-primary" href="#/add">Add words</a>
    </section>`;
}

function monthBounds(today) {
  const [y, m] = today.split('-').map(Number);
  return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()];
}

async function renderStats(root, { intro = false } = {}) {
  const today = todayString();
  const [cards, words, meta] = await Promise.all([listCards(), listWords(), getMeta()]);

  if (words.length === 0) {
    root.innerHTML = emptyHtml();
    return false;
  }

  const cardsByWord = groupCardsByWord(cards);
  const week = weekForecast(cards, today);
  const progress = wordProgress(words, cardsByWord);
  const milestone = milestoneHtml(
    progress,
    progress.mastered > 0 ? null : earliestMastery(cards, today),
    masteredInMonth(words, cardsByWord, today),
    today
  );
  const slipping = words.filter(w => isSlipping(cardsByWord.get(w.id)));
  const [monthStart, monthEnd] = monthBounds(today);

  const sections = [
    weekHtml(week, currentStreak(meta.review_streak, today)) +
      hintHtml(reviewHint({ week, notMet: progress.notMet, reviewTarget: DEFAULTS.reviewTarget })),
    wordsHtml(progress, milestone),
    slippingHtml(slipping),
    classesHtml(classTotals(words, cardsByWord), addedBetween(words, monthStart, monthEnd), today)
  ].filter(Boolean);

  root.innerHTML = `<div class="progress${intro ? ' progress-intro' : ''}">${sections
    .map((html, i) => `<div class="progress-block" style="--block: ${i}">${html}</div>`)
    .join('')}</div>`;

  root.querySelector('#slipping-all')?.addEventListener('click', () => requestWordFilter({ type: 'slipping' }));
  root.querySelectorAll('[data-tag]').forEach(link => {
    link.addEventListener('click', () => requestWordFilter({ type: 'tag', tag: link.dataset.tag }));
  });

  const toggle = root.querySelector('#classes-toggle');
  toggle?.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Show fewer' : 'Show all';
    root.querySelectorAll('#class-rows > li').forEach((li, i) => {
      if (i >= CLASSES_SHOWN) li.hidden = !open;
    });
  });
  return true;
}

export async function renderProgress(root) {
  const today = todayString();
  root.innerHTML = `
    ${takeMessageHtml()}
    <h1 class="page-title">Progress</h1>
    <div id="progress-stats"></div>
    <div id="progress-data"></div>
  `;
  const stats = root.querySelector('#progress-stats');
  // Sections rise in on the first open of the day only, as on Today.
  const meta = await getMeta();
  const intro = meta.last_progress_intro_day !== today;
  const shown = await renderStats(stats, { intro });
  await renderDataPanel(root.querySelector('#progress-data'), { onDataChanged: () => renderStats(stats) });
  // Not spent on an empty app, where there is nothing to rise in.
  if (intro && shown) await setMetaValue('last_progress_intro_day', today);
}
