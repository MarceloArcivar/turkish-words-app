import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReview,
  introduce,
  modeFor,
  canIntroduce,
  pickDistractors,
  buildSession,
  dueCounts,
  levelDistribution,
  dueForecast,
  weekForecast,
  earliestMastery,
  masteredThisMonth,
  buildPracticeQueue,
  recordPracticeResult,
  DEFAULTS
} from './scheduler.js';

function card(overrides = {}) {
  return {
    id: 'c1',
    word_id: 'w1',
    direction: 'tr_to_en',
    level: 1,
    due_at: null,
    last_reviewed_at: null,
    correct_count: 0,
    wrong_count: 0,
    introduced_at: null,
    deleted: false,
    ...overrides
  };
}

function word(overrides = {}) {
  return {
    id: 'w1',
    tr: 'görmek',
    en: 'to see',
    tags: '',
    deleted: false,
    ...overrides
  };
}

// --- applyReview ---------------------------------------------------------

test('level 3 correct on 2026-01-01 gives level 4 due 2026-01-17', () => {
  const c = card({ level: 3 });
  const next = applyReview(c, true, '2026-01-01');
  assert.equal(next.level, 4);
  assert.equal(next.due_at, '2026-01-17');
});

test('level 5 correct gives level 6 due 180 days out', () => {
  const c = card({ level: 5 });
  const next = applyReview(c, true, '2026-01-01');
  assert.equal(next.level, 6);
  assert.equal(next.due_at, '2026-06-30');
});

test('level 6 correct gives level 7 with null due_at', () => {
  const c = card({ level: 6 });
  const next = applyReview(c, true, '2026-01-01');
  assert.equal(next.level, 7);
  assert.equal(next.due_at, null);
});

test('level 6 wrong gives level 3 due 7 days out, not level 1', () => {
  const c = card({ level: 6 });
  const next = applyReview(c, false, '2026-01-01');
  assert.equal(next.level, 3);
  assert.equal(next.due_at, '2026-01-08');
});

// FAILURE_MODE 'demote_two': two boxes down, never below box 1.
for (const [from, to] of [[5, 3], [4, 2], [3, 1], [2, 1], [1, 1]]) {
  test(`box ${from} wrong gives box ${to} due tomorrow`, () => {
    const c = card({ level: from, due_at: '2026-01-01', wrong_count: 2 });
    const next = applyReview(c, false, '2026-01-01');
    assert.equal(next.level, to);
    assert.equal(next.due_at, '2026-01-02');
    assert.equal(next.wrong_count, 3);
  });
}

test('mastered wrong still gives box 3 due 7 days out with demote_two', () => {
  const c = card({ level: 6, due_at: '2026-01-01' });
  const next = applyReview(c, false, '2026-01-01');
  assert.equal(next.level, 3);
  assert.equal(next.due_at, '2026-01-08');
  assert.equal(next.wrong_count, 1);
});

test('applyReview does not mutate its input', () => {
  const c = card({ level: 3 });
  const frozen = JSON.stringify(c);
  applyReview(c, true, '2026-01-01');
  assert.equal(JSON.stringify(c), frozen);
});

// --- introduce -------------------------------------------------------------

test('introduce moves level 0 to level 1 due tomorrow', () => {
  const c = card({ level: 0, due_at: null });
  const next = introduce(c, '2026-01-01');
  assert.equal(next.level, 1);
  assert.equal(next.due_at, '2026-01-02');
  assert.equal(next.introduced_at, '2026-01-01');
});

test('introduce does not mutate its input', () => {
  const c = card({ level: 0 });
  const frozen = JSON.stringify(c);
  introduce(c, '2026-01-01');
  assert.equal(JSON.stringify(c), frozen);
});

// --- modeFor / canIntroduce -------------------------------------------------

test('modeFor returns choice at level 2 and type at level 3', () => {
  assert.equal(modeFor(card({ level: 2 })), 'choice');
  assert.equal(modeFor(card({ level: 3 })), 'type');
});

test('modeFor returns introduce at level 0', () => {
  assert.equal(modeFor(card({ level: 0 })), 'introduce');
});

test('en_to_tr card is never introduced when sibling tr_to_en is level 1', () => {
  const enToTr = card({ direction: 'en_to_tr', level: 0 });
  const sibling = card({ direction: 'tr_to_en', level: 1 });
  assert.equal(canIntroduce(enToTr, sibling), false);
});

test('en_to_tr card is introducible once sibling reaches level 2', () => {
  const enToTr = card({ direction: 'en_to_tr', level: 0 });
  const sibling = card({ direction: 'tr_to_en', level: 2 });
  assert.equal(canIntroduce(enToTr, sibling), true);
});

test('tr_to_en card is always introducible regardless of sibling', () => {
  const trToEn = card({ direction: 'tr_to_en', level: 0 });
  assert.equal(canIntroduce(trToEn, null), true);
});

// --- pickDistractors ---------------------------------------------------------

test('pickDistractors never returns a synonym of the correct answer', () => {
  const target = word({ id: 'w1', tr: 'araba', en: 'car' });
  const synonym = word({ id: 'w2', tr: 'otomobil', en: 'car' }); // same en answer
  const others = [
    word({ id: 'w3', tr: 'ev', en: 'house' }),
    word({ id: 'w4', tr: 'kedi', en: 'cat' }),
    word({ id: 'w5', tr: 'köpek', en: 'dog' }),
    word({ id: 'w6', tr: 'kitap', en: 'book' })
  ];
  const allWords = [target, synonym, ...others];
  const c = card({ word_id: 'w1', direction: 'tr_to_en' });

  const result = pickDistractors(c, allWords, 3);
  assert.notEqual(result, 'type');
  assert.equal(result.some(w => w.id === 'w2'), false);
});

test('pickDistractors falls back to type with fewer than four usable words', () => {
  const target = word({ id: 'w1', tr: 'araba', en: 'car' });
  const one = word({ id: 'w2', tr: 'ev', en: 'house' });
  const two = word({ id: 'w3', tr: 'kedi', en: 'cat' });
  const c = card({ word_id: 'w1', direction: 'tr_to_en' });

  const result = pickDistractors(c, [target, one, two], 3);
  assert.equal(result, 'type');
});

// --- buildSession ------------------------------------------------------------

test('a card due three days ago appears in today session', () => {
  const c = card({ level: 2, due_at: '2025-12-29' });
  const entries = buildSession([c], [], '2026-01-01', {});
  assert.equal(entries.some(e => e.card.id === c.id), true);
});

test('a card due tomorrow does not appear in today session', () => {
  const c = card({ level: 2, due_at: '2026-01-02' });
  const entries = buildSession([c], [], '2026-01-01', {});
  assert.equal(entries.some(e => e.card.id === c.id), false);
});

test('with 10 or more cards due, zero new words are introduced', () => {
  const dueCards = Array.from({ length: 10 }, (_, i) =>
    card({ id: `due${i}`, word_id: `w${i}`, level: 2, due_at: '2026-01-01' })
  );
  const newCard = card({ id: 'new1', word_id: 'wnew', direction: 'tr_to_en', level: 0, due_at: null });
  const entries = buildSession([...dueCards, newCard], [], '2026-01-01', {});
  assert.equal(entries.some(e => e.mode === 'introduce'), false);
});

test('with 2 due, new words appear, capped at maxNewPerDay', () => {
  const dueCards = [
    card({ id: 'due0', word_id: 'wd0', level: 2, due_at: '2026-01-01' }),
    card({ id: 'due1', word_id: 'wd1', level: 2, due_at: '2026-01-01' })
  ];
  const newCards = Array.from({ length: 6 }, (_, i) =>
    card({ id: `new${i}`, word_id: `wn${i}`, direction: 'tr_to_en', level: 0, due_at: null })
  );
  const entries = buildSession([...dueCards, ...newCards], [], '2026-01-01', {});
  const introduced = entries.filter(e => e.mode === 'introduce');
  assert.ok(introduced.length <= DEFAULTS.maxNewPerDay);
  assert.ok(introduced.length > 0);
});

test('a single session introduces at most maxNewPerSession new words even with a much larger daily allowance left', () => {
  const newCards = Array.from({ length: 40 }, (_, i) =>
    card({ id: `new${i}`, word_id: `wn${i}`, direction: 'tr_to_en', level: 0, due_at: null })
  );
  const entries = buildSession(newCards, [], '2026-01-01', {});
  const introduced = entries.filter(e => e.mode === 'introduce');
  assert.equal(introduced.length, DEFAULTS.maxNewPerSession);
});

test('a session is capped by whatever is left of the daily allowance, even if smaller than maxNewPerSession', () => {
  const newCards = Array.from({ length: 40 }, (_, i) =>
    card({ id: `new${i}`, word_id: `wn${i}`, direction: 'tr_to_en', level: 0, due_at: null })
  );
  const meta = { new_introduced_today: `2026-01-01:${DEFAULTS.maxNewPerDay - 3}` };
  const entries = buildSession(newCards, [], '2026-01-01', meta);
  const introduced = entries.filter(e => e.mode === 'introduce');
  assert.equal(introduced.length, 3);
});

test('running several sessions in one day can work through the full daily allowance, 10 at a time', () => {
  const newCards = Array.from({ length: 25 }, (_, i) =>
    card({ id: `new${i}`, word_id: `wn${i}`, direction: 'tr_to_en', level: 0, due_at: null })
  );
  let introducedToday = 0;
  const sessionSizes = [];
  for (let session = 0; session < 5; session++) {
    const meta = { new_introduced_today: `2026-01-01:${introducedToday}` };
    const remaining = newCards.filter((_, i) => i >= introducedToday);
    const entries = buildSession(remaining, [], '2026-01-01', meta);
    const introduced = entries.filter(e => e.mode === 'introduce');
    sessionSizes.push(introduced.length);
    introducedToday += introduced.length;
  }
  assert.deepEqual(sessionSizes, [10, 10, 5, 0, 0]);
});

test('each new word produces exactly two entries, one scheduled one not', () => {
  const newCard = card({ id: 'new1', word_id: 'wnew', direction: 'tr_to_en', level: 0, due_at: null });
  const entries = buildSession([newCard], [], '2026-01-01', {});
  const forThisCard = entries.filter(e => e.card.id === 'new1');
  assert.equal(forThisCard.length, 2);
  assert.equal(forThisCard.filter(e => e.scheduled).length, 1);
  assert.equal(forThisCard.filter(e => !e.scheduled).length, 1);
});

test('an en_to_tr card whose sibling is level 1 is never introduced in session', () => {
  const enToTr = card({ id: 'en1', word_id: 'w1', direction: 'en_to_tr', level: 0, due_at: null });
  const sibling = card({ id: 'tr1', word_id: 'w1', direction: 'tr_to_en', level: 1, due_at: '2026-02-01' });
  const entries = buildSession([enToTr, sibling], [], '2026-01-01', {});
  assert.equal(entries.some(e => e.card.id === 'en1'), false);
});

test('buildSession does not mutate its input cards', () => {
  const c = card({ level: 2, due_at: '2025-12-29' });
  const frozen = JSON.stringify(c);
  buildSession([c], [], '2026-01-01', {});
  assert.equal(JSON.stringify(c), frozen);
});

// --- dueCounts -----------------------------------------------------------------

test('dueCounts reports due, mastered, retired and total', () => {
  const cards = [
    card({ id: 'a', level: 2, due_at: '2026-01-01' }),
    card({ id: 'b', level: 6, due_at: '2026-06-01' }),
    card({ id: 'c', level: 7, due_at: null }),
    card({ id: 'd', level: 3, due_at: '2026-02-01' })
  ];
  const counts = dueCounts(cards, '2026-01-01', {});
  assert.equal(counts.due, 1);
  assert.equal(counts.mastered, 1);
  assert.equal(counts.retired, 1);
  assert.equal(counts.total, 4);
});

// --- levelDistribution / dueForecast / masteredThisMonth -------------------

test('levelDistribution counts only levels 1-5, ignoring new/mastered/retired', () => {
  const cards = [
    card({ id: 'a', level: 0 }),
    card({ id: 'b', level: 1 }),
    card({ id: 'c', level: 1 }),
    card({ id: 'd', level: 3 }),
    card({ id: 'e', level: 6 }),
    card({ id: 'f', level: 7 })
  ];
  const dist = levelDistribution(cards);
  assert.deepEqual(dist, { 1: 2, 2: 0, 3: 1, 4: 0, 5: 0 });
});

test('levelDistribution excludes deleted cards', () => {
  const cards = [card({ id: 'a', level: 2, deleted: true }), card({ id: 'b', level: 2 })];
  assert.equal(levelDistribution(cards)[2], 1);
});

test('dueForecast buckets due cards by day for the requested window', () => {
  const cards = [
    card({ id: 'a', level: 2, due_at: '2026-01-01' }),
    card({ id: 'b', level: 3, due_at: '2026-01-01' }),
    card({ id: 'c', level: 2, due_at: '2026-01-03' }),
    card({ id: 'd', level: 0, due_at: null })
  ];
  const forecast = dueForecast(cards, '2026-01-01', 3);
  assert.deepEqual(forecast, [2, 0, 1]);
});

test('masteredThisMonth counts mastered_at within the given month only', () => {
  const cards = [
    card({ id: 'a', level: 6, mastered_at: '2026-01-15' }),
    card({ id: 'b', level: 7, mastered_at: '2026-01-02' }),
    card({ id: 'c', level: 6, mastered_at: '2025-12-20' })
  ];
  assert.equal(masteredThisMonth(cards, '2026-01-31'), 2);
});

// --- Practice mode -----------------------------------------------------------

test('buildPracticeQueue only draws from levels 1-5', () => {
  const cards = [
    card({ id: 'a', level: 0 }),
    card({ id: 'b', level: 6 }),
    card({ id: 'c', level: 7 }),
    card({ id: 'd', level: 3 })
  ];
  const queue = buildPracticeQueue(cards, 10);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].card.id, 'd');
});

test('buildPracticeQueue respects the count cap', () => {
  const cards = Array.from({ length: 8 }, (_, i) => card({ id: `c${i}`, level: 2 }));
  assert.equal(buildPracticeQueue(cards, 5).length, 5);
});

test('recordPracticeResult only touches correct_count/wrong_count', () => {
  const c = card({ level: 3, due_at: '2026-01-05', correct_count: 2, wrong_count: 1 });
  const correct = recordPracticeResult(c, true);
  assert.equal(correct.correct_count, 3);
  assert.equal(correct.wrong_count, 1);
  assert.equal(correct.level, 3);
  assert.equal(correct.due_at, '2026-01-05');

  const wrong = recordPracticeResult(c, false);
  assert.equal(wrong.correct_count, 2);
  assert.equal(wrong.wrong_count, 2);
  assert.equal(wrong.level, 3);
});

test('recordPracticeResult does not mutate its input', () => {
  const c = card({ level: 3 });
  const frozen = JSON.stringify(c);
  recordPracticeResult(c, true);
  assert.equal(JSON.stringify(c), frozen);
});

// --- weekForecast / earliestMastery ------------------------------------------

test('weekForecast counts overdue cards as due today, then six days ahead', () => {
  const cards = [
    card({ id: 'a', level: 2, due_at: '2026-12-20' }),
    card({ id: 'b', level: 3, due_at: '2026-12-28' }),
    card({ id: 'c', level: 1, due_at: '2026-12-29' }),
    card({ id: 'd', level: 4, due_at: '2027-01-03' }),
    card({ id: 'e', level: 4, due_at: '2027-01-04' }),
    card({ id: 'f', level: 0, due_at: null }),
    card({ id: 'g', level: 2, due_at: '2026-12-20', deleted: true })
  ];
  const week = weekForecast(cards, '2026-12-28');
  assert.deepEqual(week.map(d => d.date), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'
  ]);
  assert.deepEqual(week.map(d => d.count), [2, 1, 0, 0, 0, 0, 1]);
  assert.equal(week[0].count, dueCounts(cards, '2026-12-28', {}).due);
});

test('earliestMastery adds the remaining intervals from the later of due date and today', () => {
  const today = '2026-12-28';
  // Level 5 masters on its next correct answer.
  assert.equal(earliestMastery([card({ level: 5, due_at: '2027-01-10' })], today), '2027-01-10');
  // Overdue: counted from today, not from the past due date.
  assert.equal(earliestMastery([card({ level: 5, due_at: '2026-12-01' })], today), today);
  // Level 4: one more step of 35 days.
  assert.equal(earliestMastery([card({ level: 4, due_at: today })], today), '2027-02-01');
  // Level 1: 3 + 7 + 16 + 35 = 61 days.
  assert.equal(earliestMastery([card({ level: 1, due_at: '2026-12-29' })], today), '2027-02-28');
});

test('earliestMastery treats a card not met yet as introduced today', () => {
  assert.equal(earliestMastery([card({ level: 0, due_at: null })], '2026-12-28'), '2027-02-28');
});

test('earliestMastery picks the soonest card and ignores mastered, retired and deleted ones', () => {
  const cards = [
    card({ id: 'a', level: 1, due_at: '2026-12-29' }),
    card({ id: 'b', level: 3, due_at: '2027-01-02' }),
    card({ id: 'c', level: 5, due_at: '2026-12-30', deleted: true }),
    card({ id: 'd', level: 6, due_at: '2027-06-01' }),
    card({ id: 'e', level: 7, due_at: null })
  ];
  // Level 3 due 2 Jan: + 16 + 35 = 22 Feb.
  assert.equal(earliestMastery(cards, '2026-12-28'), '2027-02-22');
  assert.equal(earliestMastery([card({ level: 6 })], '2026-12-28'), null);
  assert.equal(earliestMastery([], '2026-12-28'), null);
});
