import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOX_DONE,
  boxOf,
  classDate,
  countBoxes,
  estimateMinutes,
  hasTag,
  isSlipping,
  latestClass,
  nextDue
} from './wordstats.js';

function pair(tr, en = 0, wrong = 0) {
  return { tr_to_en: { level: tr, wrong_count: wrong }, en_to_tr: { level: en, wrong_count: 0 } };
}

test('a word sits in its recognition box until either direction is mastered', () => {
  assert.equal(boxOf(undefined), 0);
  assert.equal(boxOf(pair(0)), 0);
  assert.equal(boxOf(pair(3, 1)), 3);
  assert.equal(boxOf(pair(6, 2)), BOX_DONE);
  assert.equal(boxOf(pair(1, 7)), BOX_DONE);
});

test('every word is counted exactly once', () => {
  const pairs = [pair(0), pair(1), pair(1, 1), pair(2, 1), pair(5, 4), pair(6, 3), pair(7, 7)];
  const words = pairs.map((_, i) => ({ id: String(i) }));
  const counts = countBoxes(words, new Map(pairs.map((p, i) => [String(i), p])));
  assert.deepEqual(counts, { boxes: { 1: 2, 2: 1, 3: 0, 4: 0, 5: 1 }, learning: 4, done: 2, notMet: 1 });
});

test('slipping needs repeated mistakes and a low box', () => {
  assert.equal(isSlipping(pair(1, 0, 3)), true);
  assert.equal(isSlipping(pair(1, 0, 2)), false);
  assert.equal(isSlipping(pair(3, 0, 5)), false);
});

test('the latest class wins, whatever other tags are present', () => {
  const words = [
    { id: 'a', tags: 'class-2026-12-11' },
    { id: 'b', tags: 'food, class-2026-12-18' },
    { id: 'c', tags: 'class-2026-12-18' },
    { id: 'd', tags: 'zoo' },
    { id: 'e' }
  ];
  const cards = new Map([['b', pair(2)], ['c', pair(0)]]);
  assert.deepEqual(latestClass(words, cards), { tag: 'class-2026-12-18', date: '2026-12-18', added: 2, notMet: 1 });
  assert.equal(latestClass([{ id: 'd', tags: 'zoo' }], cards), null);
});

test('a renamed class tag is not read as a class', () => {
  assert.equal(classDate('class-2026-12-18'), '2026-12-18');
  assert.equal(classDate('class-monday'), null);
  assert.equal(hasTag({ tags: 'class-2026-12-18b' }, 'class-2026-12-18'), false);
});

test('next due counts words, not cards, on the first day after today', () => {
  const cards = [
    { word_id: 'a', level: 1, due_at: '2026-12-21' },
    { word_id: 'a', level: 2, due_at: '2026-12-21' },
    { word_id: 'b', level: 1, due_at: '2026-12-21' },
    { word_id: 'c', level: 1, due_at: '2026-12-25' },
    { word_id: 'd', level: 1, due_at: '2026-12-20' }
  ];
  assert.deepEqual(nextDue(cards, '2026-12-20'), { count: 2, inDays: 1 });
  assert.equal(nextDue([], '2026-12-20'), null);
});

test('the time estimate is never zero', () => {
  assert.equal(estimateMinutes(18), 6);
  assert.equal(estimateMinutes(1), 1);
});
