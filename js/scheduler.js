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

export const FAILURE_MODE = 'demote_two'; // or 'reset', 'demote_one'

// Boxes a wrong answer costs in each mode. Never below box 1.
const FAILURE_DROP = { reset: Infinity, demote_one: 1, demote_two: 2 };
if (!(FAILURE_MODE in FAILURE_DROP)) throw new Error(`Unknown FAILURE_MODE: ${FAILURE_MODE}`);

export const DEFAULTS = {
  reviewTarget: 10,
  // Daily ceiling on new introductions, spread across sessions by
  // maxNewPerSession rather than delivered all at once.
  maxNewPerDay: 100,
  maxNewPerSession: 10,
  // reviewTarget + maxNewPerSession (introduce) + maxNewPerSession
  // (reinforcement) — enough room for a full batch of each in one session.
  maxEntries: 30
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
    next.level = Math.max(1, card.level - FAILURE_DROP[FAILURE_MODE]);
    next.due_at = addDays(today, 1);
  }
  return next;
}

export function introduce(card, today) {
  return {
    ...card,
    level: 1,
    due_at: addDays(today, 1),
    introduced_at: today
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
  const { reviewTarget, maxNewPerDay, maxNewPerSession, maxEntries } = { ...DEFAULTS, ...opts };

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
    // The daily allowance can be large (DEFAULTS.maxNewPerDay); this is what
    // spreads it across several sessions instead of dumping it all into one.
    const sessionCap = Math.min(allowanceLeft, maxNewPerSession);

    const eligible = cards.filter(
      c => !c.deleted && c.level === LEVEL_NEW && canIntroduce(c, findSibling(c, cards))
    );

    const chosen = eligible.slice(0, sessionCap);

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

// Cards actively in rotation, one count per level 1-5. Levels 0 (new), 6
// (mastered) and 7 (retired) are reported elsewhere (dueCounts) since they
// aren't "in progress" in the same sense.
export function levelDistribution(cards) {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  cards
    .filter(c => !c.deleted)
    .forEach(c => {
      if (dist[c.level] !== undefined) dist[c.level]++;
    });
  return dist;
}

// One count per day for the next `days` days, starting today. Only counts
// cards that are actually scheduled (level 1-6, due_at set) — new and
// retired cards never show up in a due forecast.
export function dueForecast(cards, today, days = 14) {
  const active = cards.filter(c => !c.deleted && c.level >= 1 && c.level <= 6 && c.due_at);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    return active.filter(c => c.due_at === date).length;
  });
}

// Progress's week: today plus the next six days. Unlike dueForecast, day 0
// takes in everything overdue as well, so it matches Today's "N to review" —
// an overdue card is work for today, not for a day that has passed.
export function weekForecast(cards, today) {
  const { due } = dueCounts(cards, today, {});
  const ahead = dueForecast(cards, today, 7);
  return ahead.map((count, i) => ({ date: addDays(today, i), count: i === 0 ? due : count }));
}

// The soonest any card could reach level 6 if every answer from now on were
// right and every review were done the day it falls due. A level 5 card
// masters on its next correct answer, so it adds nothing beyond its due date.
// A card not met yet could be introduced today, which makes it level 1 due
// tomorrow.
export function earliestMastery(cards, today) {
  const remaining = level => {
    let days = 0;
    for (let k = level + 1; k <= 5; k++) days += INTERVALS[k];
    return days;
  };
  const dates = cards
    .filter(c => !c.deleted && c.level >= LEVEL_NEW && c.level <= 5)
    .map(c => {
      if (c.level === LEVEL_NEW) return addDays(today, INTERVALS[1] + remaining(1));
      const from = c.due_at && c.due_at > today ? c.due_at : today;
      return addDays(from, remaining(c.level));
    });
  if (dates.length === 0) return null;
  return dates.reduce((min, d) => (d < min ? d : min));
}

// mastered_at is stamped with the same 'YYYY-MM-DD' `today` string
// applyReview receives, so a plain string-prefix comparison is enough — no
// date parsing needed.
export function masteredThisMonth(cards, today) {
  const month = today.slice(0, 7);
  return cards.filter(c => !c.deleted && c.mastered_at && c.mastered_at.slice(0, 7) === month).length;
}

// Practice draws random cards from levels 1-5 regardless of due date and
// never introduces new words — see scheduling-engine.md §9.
export function buildPracticeQueue(cards, count = DEFAULTS.reviewTarget) {
  const eligible = cards.filter(c => !c.deleted && c.level >= 1 && c.level <= 5);
  return shuffle(eligible)
    .slice(0, count)
    .map(card => ({ card, mode: MODES[card.level] }));
}

// Practice writes correct_count/wrong_count only — no level, no due_at, no
// scheduling effect at all. See scheduling-engine.md §9.
export function recordPracticeResult(card, wasCorrect) {
  const next = { ...card };
  if (wasCorrect) {
    next.correct_count = (card.correct_count || 0) + 1;
  } else {
    next.wrong_count = (card.wrong_count || 0) + 1;
  }
  return next;
}
