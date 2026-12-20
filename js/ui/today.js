import { listCards, listWords, getMeta } from '../db.js';
import { dueCounts, todayString } from '../scheduler.js';
import { BOXES, countBoxes, estimateMinutes, isSlipping, latestClass, nextDue } from '../wordstats.js';
import { escapeHtml, firstAlt, formatShortDate, formatTurkishDate, groupCardsByWord, plural } from './format.js';
import { ICONS } from './icons.js';
import { takePasteMessage } from './paste.js';
import { requestWordFilter } from './words.js';

const SLIPPING_NAMES = 4;

// Only the first visit to an empty app opens Add by itself. Doing it every
// time would trap a new phone there, with no way to reach Import.
let offeredAdd = false;

// İznik star tile: a square and the same square turned 45 degrees.
const TILE_PATTERN = `
  <svg class="home-pattern" aria-hidden="true" focusable="false">
    <defs>
      <pattern id="iznik-tile" width="56" height="56" patternUnits="userSpaceOnUse">
        <rect class="tile-line" x="14" y="14" width="28" height="28"/>
        <rect class="tile-line" x="14" y="14" width="28" height="28" transform="rotate(45 28 28)"/>
        <circle class="tile-dot" cx="28" cy="28" r="2.5"/>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#iznik-tile)"/>
  </svg>`;

function comingUp(next, notMet) {
  if (!next) return notMet > 0 ? `${plural(notMet, 'new word')} for tomorrow` : 'Nothing else is scheduled';
  const when = next.inDays === 1 ? 'tomorrow' : `in ${next.inDays} days`;
  return `${plural(next.count, 'word')} due ${when}`;
}

function heroFor({ wordCount, due, newAvailable, notMet, next }) {
  if (wordCount === 0) {
    return { title: 'No words yet', sub: 'Add a few to start', action: 'Add words', href: '#/add' };
  }
  if (due > 0) {
    const minutes = `about\u00a0${estimateMinutes(due)}\u00a0min`;
    const waiting = notMet > 0 ? `${plural(notMet, 'new word')} ${notMet === 1 ? 'waits' : 'wait'} after that · ` : '';
    return {
      title: `${due} to review`,
      sub: waiting ? waiting + minutes : minutes[0].toUpperCase() + minutes.slice(1),
      action: 'Start review',
      href: '#/session'
    };
  }
  // New words only enter through a session, so this state needs a button too.
  if (newAvailable > 0) {
    return {
      title: `${newAvailable} to learn`,
      sub: `Nothing to review · about\u00a0${estimateMinutes(newAvailable)}\u00a0min`,
      action: 'Start learning',
      href: '#/session'
    };
  }
  return { title: 'All done for today', sub: comingUp(next, notMet) };
}

function heroHtml(hero, today) {
  return `
    <header class="home-header">
      ${TILE_PATTERN}
      <div class="home-header-inner">
        <p class="home-date" lang="tr">${formatTurkishDate(today)}</p>
        <h1 class="home-hero">${hero.title}</h1>
        <p class="home-sub">${hero.sub}</p>
        ${hero.action ? `<a class="home-start" href="${hero.href}">${hero.action}${ICONS.arrow}</a>` : ''}
      </div>
    </header>`;
}

function boxHtml({ boxes, learning, done }) {
  return `
    <section class="home-box" aria-labelledby="home-box-title">
      <div class="section-head">
        <h2 class="section-title" id="home-box-title">Your box</h2>
        <p class="section-meta">${learning} learning · ${done} mastered</p>
      </div>
      <ul class="box-tiles">
        ${BOXES.map(b => `<li class="box-tile box-tile-${b}"><b>${boxes[b]}</b><span>box ${b}</span></li>`).join('')}
        <li class="box-tile box-tile-done" aria-label="${done} mastered">${ICONS.tick}<b>${done}</b></li>
      </ul>
    </section>`;
}

function rowHtml({ id, tone, icon, title, meta, href }) {
  return `
    <li>
      <a class="home-row" id="${id}" href="${href}">
        <span class="home-row-icon home-row-icon-${tone}">${icon}</span>
        <span class="home-row-text">
          <span class="home-row-title">${title}</span>
          <span class="home-row-meta">${meta}</span>
        </span>
        ${ICONS.chevron}
      </a>
    </li>`;
}

function rowsFor({ lastClass, slipping, learning }) {
  const rows = [];
  if (lastClass) {
    const notMet = lastClass.notMet > 0 ? `${lastClass.notMet} not met yet` : 'all met';
    rows.push({
      id: 'row-class',
      tone: 'class',
      icon: ICONS.classList,
      title: `Class · ${formatShortDate(lastClass.date)}`,
      meta: `${plural(lastClass.added, 'word')} added · ${notMet}`,
      href: '#/words',
      filter: { type: 'tag', tag: lastClass.tag }
    });
  }
  if (slipping.length > 0) {
    rows.push({
      id: 'row-slipping',
      tone: 'slipping',
      icon: ICONS.slipping,
      title: `${plural(slipping.length, 'word')} ${slipping.length === 1 ? 'keeps' : 'keep'} slipping`,
      meta: slipping.slice(0, SLIPPING_NAMES).map(w => escapeHtml(firstAlt(w.tr))).join(' · '),
      href: '#/words',
      filter: { type: 'struggling' }
    });
  }
  // Practice draws from boxes 1–5, so before that it would open on nothing.
  if (learning > 0) {
    rows.push({
      id: 'row-practice',
      tone: 'practice',
      icon: ICONS.practice,
      title: 'Practice',
      meta: 'Free drill · nothing is scored',
      href: '#/practice'
    });
  }
  return rows;
}

export async function renderToday(root) {
  const today = todayString();
  const [words, cards, meta] = await Promise.all([listWords(), listCards(), getMeta()]);

  if (words.length === 0 && !offeredAdd) {
    offeredAdd = true;
    location.hash = '#/add';
    return;
  }

  const cardsByWord = groupCardsByWord(cards);
  const { due, newAvailable } = dueCounts(cards, today, meta);
  const counts = countBoxes(words, cardsByWord);
  const hero = heroFor({
    wordCount: words.length,
    due,
    newAvailable,
    notMet: counts.notMet,
    next: nextDue(cards, today)
  });
  const rows = rowsFor({
    lastClass: latestClass(words, cardsByWord),
    slipping: words.filter(w => isSlipping(cardsByWord.get(w.id))),
    learning: counts.learning
  });
  const message = takePasteMessage();

  root.innerHTML = `
    <div class="home">
      ${heroHtml(hero, today)}
      <div class="home-body">
        ${message ? `<p class="today-message" role="status">${message}</p>` : ''}
        ${boxHtml(counts)}
        ${rows.length > 0 ? `<ul class="home-rows">${rows.map(rowHtml).join('')}</ul>` : ''}
      </div>
    </div>`;

  rows.filter(r => r.filter).forEach(r => {
    root.querySelector(`#${r.id}`).addEventListener('click', () => requestWordFilter(r.filter));
  });
}
