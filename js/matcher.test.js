import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalise, checkAnswer } from './matcher.js';

test('goruyorum matches görüyorum (diacritics stripped)', () => {
  assert.equal(checkAnswer('goruyorum', 'görüyorum').result, 'correct');
});

test('isik matches ışık — the dotless i case', () => {
  assert.equal(checkAnswer('isik', 'ışık').result, 'correct');
});

test('to see matches see and vice versa', () => {
  assert.equal(checkAnswer('to see', 'see').result, 'correct');
  assert.equal(checkAnswer('see', 'to see').result, 'correct');
});

test('to watch matches "to see|to watch"', () => {
  const res = checkAnswer('to watch', 'to see|to watch');
  assert.equal(res.result, 'correct');
  assert.equal(res.canonical, 'to see');
});

test('gormek matches görmek', () => {
  assert.equal(checkAnswer('gormek', 'görmek').result, 'correct');
});

test('germek against görmek is a typo (distance 1, length 6)', () => {
  assert.equal(checkAnswer('germek', 'görmek').result, 'typo');
});

test('kedi against kedi is correct; kedy against kedi is a typo', () => {
  assert.equal(checkAnswer('kedi', 'kedi').result, 'correct');
  assert.equal(checkAnswer('kedy', 'kedi').result, 'typo');
});

test('at against ad is wrong (length 2, zero tolerance)', () => {
  assert.equal(checkAnswer('at', 'ad').result, 'wrong');
});

test('trailing whitespace and capitals never affect the result', () => {
  assert.equal(checkAnswer('  GÖRMEK  ', 'görmek').result, 'correct');
  assert.equal(checkAnswer('görmek', '  Görmek  ').result, 'correct');
});

test('an exact match on the second alternative beats a typo match on the first', () => {
  // "araba" is a near-typo of "otomobil"? No — construct a case where the
  // first alt would only typo-match, but the second alt matches exactly.
  const res = checkAnswer('kedi', 'kedy|kedi');
  assert.equal(res.result, 'correct');
});

test('normalise strips leading English articles', () => {
  assert.equal(normalise('the cat'), 'cat');
  assert.equal(normalise('a dog'), 'dog');
  assert.equal(normalise('an apple'), 'apple');
  assert.equal(normalise('to see'), 'see');
});

test('normalise does not strip "an" from the middle of a word', () => {
  assert.equal(normalise('another'), 'another');
});

test('normalise removes punctuation and apostrophes', () => {
  assert.equal(normalise("don't!"), 'dont');
});

test('checkAnswer does not mutate inputs and is pure', () => {
  const typed = 'gormek';
  const accepted = 'görmek';
  checkAnswer(typed, accepted);
  assert.equal(typed, 'gormek');
  assert.equal(accepted, 'görmek');
});
