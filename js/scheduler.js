// scheduler.js — the Leitner engine. Pure functions only: no DOM, no db,
// no Date.now(). Every function that needs "now" takes it as an argument.

export const INTERVALS = {
  1: 1,
  2: 3,
  3: 7,
  4: 16,
  5: 35
};

export const MODES = {
  1: 'choice',
  2: 'choice',
  3: 'type',
  4: 'type',
  5: 'type',
  6: 'type'
};

export const LEVEL_NEW = 0;
export const LEVEL_MASTERED = 6;
export const LEVEL_RETIRED = 7;

export const MASTERED_CHECK_DAYS = 180;
export const MASTERED_FAIL_LEVEL = 3;

export const FAILURE_MODE = 'reset'; // or 'demote_one'

export const DEFAULTS = {
  reviewTarget: 10,
  maxNewPerDay: 4,
  maxEntries: 18
};

export function todayString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return todayString(dt);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * @param card  {level, due_at, correct_count, wrong_count, ...}
 * @param wasCorrect boolean
 * @param today ISO date string 'YYYY-MM-DD'
 * @returns a new card object — never mutates the input
 */
export function applyReview(card, wasCorrect, today) {
  const next = { ...card };
  next.last_reviewed_at = today;
  next.dirty = 1;

  if (wasCorrect) {
    next.correct_count = (card.correct_count || 0) + 1;

    if (card.level >= 1 && card.level <= 4) {
      next.level = card.level + 1;
      next.due_at = addDays(today, INTERVALS[next.level]);
    } else if (card.level === 5) {
      next.level = LEVEL_MASTERED;
      next.due_at = addDays(today, MASTERED_CHECK_DAYS);
      next.mastered_at = today;
    } else if (card.level === LEVEL_MASTERED) {
      next.level = LEVEL_RETIRED;
      next.due_at = null;
    }
    return next;
  }

  next.wrong_count = (card.wrong_count || 0) + 1;

  if (card.level === LEVEL_MASTERED) {
    next.level = MASTERED_FAIL_LEVEL;
    next.due_at = addDays(today, 7);
  } else {
    next.level = FAILURE_MODE === 'demote_one' ? Math.max(1, card.level - 1) : 1;
    next.due_at = addDays(today, 1);
  }
  return next;
}

export function introduce(card, today) {
  return {
    ...card,
    level: 1,
    due_at: addDays(today, 1),
    introduced_at: today,
    dirty: 1
  };
}

export function modeFor(card) {
  if (card.level === 0) return 'introduce';
  return MODES[card.level];
}

export function canIntroduce(card, siblingCard) {
  if (card.direction === 'tr_to_en') return true;
  return !!(siblingCard && siblingCard.level >= 2);
}

function firstAlt(field) {
  return String(field || '').split('|')[0].trim();
}

function canonicalKey(field) {
  return firstAlt(field).toLocaleLowerCase('tr');
}

/**
 * @param card current card being tested
 * @param allWords array of word objects
 * @returns array of up to n distractor word objects, or the string 'type'
 *          as a fallback when there are too few usable words.
 */
export function pickDistractors(card, allWords, n = 3) {
  const targetWord = allWords.find(w => w.id === card.word_id);
  if (!targetWord) return 'type';

  const answerField = card.direction === 'tr_to_en' ? 'en' : 'tr';
  const correctKey = canonicalKey(targetWord[answerField]);
  const correctLen = firstAlt(targetWord[answerField]).length;

  const pool = allWords.filter(w => {
    if (w.id === targetWord.id) return false;
    if (w.deleted) return false;
    return canonicalKey(w[answerField]) !== correctKey;
  });

  if (pool.length < n) return 'type';

  const targetTags = new Set(
    String(targetWord.tags || '')
      .split(',')
      .map(t => t.trim())
      .filter(Boolean)
  );

  const scored = pool.map(w => {
    const wTags = String(w.tags || '')
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
    const sharesTag = wTags.some(t => targetTags.has(t));
    const lenDiff = Math.abs(firstAlt(w[answerField]).length - correctLen);
    return { w, sharesTag, lenDiff, rand: Math.random() };
  });

  scored.sort((a, b) => {
    if (a.sharesTag !== b.sharesTag) return a.sharesTag ? -1 : 1;
    if (a.lenDiff !== b.lenDiff) return a.lenDiff - b.lenDiff;
    return a.rand - b.rand;
  });

  return scored.slice(0, n).map(s => s.w);
}

function alreadyIntroducedToday(meta, today) {
  const raw = meta && meta.new_introduced_today;
  if (!raw) return 0;
  const [date, count] = raw.split(':');
  if (date !== today) return 0;
  return Number(count) || 0;
}

function findSibling(card, cards) {
  return cards.find(c => c.word_id === card.word_id && c.direction !== card.direction);
}

export function buildSession(cards, words, today, meta, opts = {}) {
  const { reviewTarget, maxNewPerDay, maxEntries } = { ...DEFAULTS, ...opts };

  const dueCards = cards.filter(
    c => !c.deleted && c.level >= 1 && c.level <= 6 && c.due_at !== null && c.due_at <= today
  );

  const dueSorted = shuffle(dueCards).sort((a, b) => {
    if (a.due_at !== b.due_at) return a.due_at < b.due_at ? -1 : 1;
    return a.level - b.level;
  });

  const takenDue = dueSorted.slice(0, reviewTarget);
  const reviewEntries = takenDue.map(card => ({ card, mode: modeFor(card), scheduled: true }));

  let introEntries = [];
  let reinforcementEntries = [];

  if (dueSorted.length < reviewTarget) {
    const allowanceLeft = Math.max(0, maxNewPerDay - alreadyIntroducedToday(meta, today));

    const eligible = cards.filter(
      c => !c.deleted && c.level === LEVEL_NEW && canIntroduce(c, findSibling(c, cards))
    );

    const chosen = eligible.slice(0, allowanceLeft);

    introEntries = chosen.map(card => ({ card, mode: 'introduce', scheduled: true }));
    reinforcementEntries = chosen.map(card => ({ card, mode: 'choice', scheduled: false }));
  }

  let combined = [...reviewEntries, ...introEntries, ...reinforcementEntries];
  if (combined.length > maxEntries) combined = combined.slice(0, maxEntries);

  const finalIntros = combined.filter(e => e.mode === 'introduce');
  const finalReviews = shuffle(combined.filter(e => e.scheduled && e.mode !== 'introduce'));
  const finalReinforcements = combined.filter(e => !e.scheduled);

  const final = [...finalIntros, ...finalReviews];
  finalReinforcements.forEach(rEntry => {
    const introIdx = final.findIndex(e => e.card.id === rEntry.card.id && e.mode === 'introduce');
    let insertAt = introIdx === -1 ? final.length : introIdx + 4;
    if (insertAt > final.length) insertAt = final.length;
    final.splice(insertAt, 0, rEntry);
  });

  return final;
}

export function dueCounts(cards, today, meta) {
  const active = cards.filter(c => !c.deleted);

  const due = active.filter(
    c => c.level >= 1 && c.level <= 6 && c.due_at !== null && c.due_at <= today
  ).length;

  const mastered = active.filter(c => c.level === LEVEL_MASTERED).length;
  const retired = active.filter(c => c.level === LEVEL_RETIRED).length;
  const total = active.length;

  let newAvailable = 0;
  if (due < DEFAULTS.reviewTarget) {
    const allowanceLeft = Math.max(0, DEFAULTS.maxNewPerDay - alreadyIntroducedToday(meta, today));
    const eligible = active.filter(
      c => c.level === LEVEL_NEW && canIntroduce(c, findSibling(c, active))
    );
    newAvailable = Math.min(allowanceLeft, eligible.length);
  }

  return { due, newAvailable, mastered, retired, total };
}
