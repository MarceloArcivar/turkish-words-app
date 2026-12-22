import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findDuplicateWords,
  fromServerRow,
  nextCursor,
  parseTime,
  pickPulledWinners,
  pullSince,
  pulledRowWins,
  rowsToPush,
  toDateOnly,
  toServerRow
} from './syncmerge.js';

const card = (id, updated_at, extra = {}) => ({ id, updated_at, ...extra });

test('the app format and the Postgres format are read as the same moment', () => {
  const app = parseTime('2026-12-22T19:00:00.123Z');
  assert.equal(parseTime('2026-12-22T19:00:00.123+00:00'), app);
  assert.equal(parseTime('2026-12-22T19:00:00.123456+00:00'), app);
  assert.equal(parseTime('2026-12-22 19:00:00.123+00'), app);
  assert.equal(parseTime('2026-12-22T21:00:00.123+02:00'), app);
});

test('unreadable timestamps are NaN, never a guess', () => {
  assert.ok(Number.isNaN(parseTime(null)));
  assert.ok(Number.isNaN(parseTime('')));
  assert.ok(Number.isNaN(parseTime('yesterday')));
});

test('a pulled row wins only when it is strictly newer', () => {
  const local = card('a', '2026-12-22T19:00:00.000Z');
  assert.equal(pulledRowWins(local, card('a', '2026-12-22T19:00:00.001+00:00')), true);
  assert.equal(pulledRowWins(local, card('a', '2026-12-22T18:59:59.999+00:00')), false);
  assert.equal(pulledRowWins(local, card('a', '2026-12-22T19:00:00+00:00')), false, 'a tie keeps local');
});

test('string order would get this wrong; date order gets it right', () => {
  // With a timezone offset, the text and the moment disagree outright:
  // "21:00+02:00" sorts after "19:30Z" but happened half an hour earlier.
  const local = card('a', '2026-12-22T19:30:00.000Z');
  const remote = card('a', '2026-12-22T21:00:00.000+02:00');
  assert.ok(remote.updated_at > local.updated_at);
  assert.equal(pulledRowWins(local, remote), false);
});

test('a missing local row always takes the pulled one', () => {
  assert.equal(pulledRowWins(undefined, card('a', '2026-12-22T19:00:00Z')), true);
});

test('a pulled row with no readable time never overwrites', () => {
  assert.equal(pulledRowWins(card('a', '2026-12-22T19:00:00Z'), card('a', null)), false);
  assert.equal(pulledRowWins(card('a', 'garbage'), card('a', '2026-12-22T19:00:00Z')), true);
});

test('a pull writes only the rows that win, newest copy first', () => {
  const local = new Map([
    ['a', card('a', '2026-12-22T19:00:00Z')],
    ['b', card('b', '2026-12-22T19:00:00Z')]
  ]);
  const winners = pickPulledWinners(local, [
    card('a', '2026-12-22T18:00:00+00:00'),
    card('b', '2026-12-22T19:05:00+00:00', { level: 2 }),
    card('b', '2026-12-22T19:10:00+00:00', { level: 3 }),
    card('c', '2026-12-22T17:00:00+00:00')
  ]);
  assert.deepEqual(winners.map(r => [r.id, r.level]), [['b', 3], ['c', undefined]]);
});

test('push takes rows changed after the last push, compared as dates', () => {
  const rows = [card('old', '2026-12-22T18:00:00.000Z'), card('new', '2026-12-22T19:00:00.001Z'), card('same', '2026-12-22T19:00:00.000Z')];
  assert.deepEqual(rowsToPush(rows, '2026-12-22T19:00:00+00:00').map(r => r.id), ['new']);
  assert.equal(rowsToPush(rows, null).length, 3, 'no push yet pushes everything');
});

test('the pull starts two minutes before the cursor', () => {
  assert.equal(pullSince('2026-12-22T19:00:00.000+00:00'), '2026-12-22T18:58:00.000Z');
  assert.equal(pullSince(null), null);
});

test('the cursor moves to the newest synced_at and never backwards', () => {
  const rows = [{ synced_at: '2026-12-22T19:00:00.5+00:00' }, { synced_at: '2026-12-22T19:00:01.250123+00:00' }];
  assert.equal(nextCursor(rows, null), '2026-12-22T19:00:01.250123+00:00');
  assert.equal(nextCursor(rows, '2026-12-23T00:00:00Z'), '2026-12-23T00:00:00Z');
  assert.equal(nextCursor([], '2026-12-22T19:00:00Z'), '2026-12-22T19:00:00Z');
});

test('server-owned and unknown columns never reach the server', () => {
  const row = toServerRow('words', {
    id: 'w', tr: 'ev', en: 'house', example: '', tags: '',
    created_at: '2026-12-22T19:00:00.000Z', updated_at: '2026-12-22T19:00:00.000Z', deleted: false,
    user_id: 'someone', synced_at: '2026-12-22T19:00:00Z', stray: 1
  });
  assert.deepEqual(Object.keys(row).sort(), ['created_at', 'deleted', 'en', 'example', 'id', 'tags', 'tr', 'updated_at']);
});

test('card dates are sent as YYYY-MM-DD, and a bad one becomes null', () => {
  const row = toServerRow('cards', {
    id: 'c', word_id: 'w', direction: 'tr_to_en', level: 6,
    due_at: '2027-01-05', mastered_at: '2026-12-01T10:00:00.000Z', last_reviewed_at: 'not a date', introduced_at: null,
    correct_count: 4, wrong_count: 1, updated_at: '2026-12-22T19:00:00.000Z'
  });
  assert.equal(row.due_at, '2027-01-05');
  assert.equal(row.mastered_at, '2026-12-01');
  assert.equal(row.last_reviewed_at, null);
  assert.equal(row.introduced_at, null);
  assert.equal(row.deleted, false, 'a missing deleted flag is sent as false');
  const sparse = toServerRow('cards', { id: 'c2', word_id: 'w', direction: 'tr_to_en', level: 0, updated_at: '2026-12-22T19:00:00.000Z' });
  assert.equal(Object.keys(sparse).length, 12, 'every column is present');
  assert.equal(sparse.correct_count, 0);
  assert.equal(sparse.due_at, null);
  assert.equal(toDateOnly(undefined), null);
});

test('pulled rows lose user_id and synced_at and take the app timestamp format', () => {
  const row = fromServerRow('cards', {
    id: 'c', word_id: 'w', direction: 'en_to_tr', level: 2, due_at: '2026-12-24',
    last_reviewed_at: '2026-12-22', mastered_at: null, introduced_at: '2026-12-20',
    correct_count: 1, wrong_count: 0, updated_at: '2026-12-22T19:00:00.123456+00:00', deleted: false,
    user_id: 'u', synced_at: '2026-12-22T19:00:01+00:00'
  });
  assert.equal(row.updated_at, '2026-12-22T19:00:00.123Z');
  assert.equal(row.due_at, '2026-12-24');
  assert.ok(!('user_id' in row) && !('synced_at' in row));
});

test('first sign-in skips local words the account already has, by normalised Turkish', () => {
  const local = [
    { id: 'l1', tr: 'Görüyorum', deleted: false },
    { id: 'l2', tr: 'ışık|ışıklar', deleted: false },
    { id: 'l3', tr: 'ev', deleted: false },
    { id: 'l4', tr: 'kedi', deleted: true },
    { id: 'same', tr: 'su', deleted: false }
  ];
  const remote = [
    { id: 'r1', tr: 'goruyorum', deleted: false },
    { id: 'r2', tr: 'isik', deleted: false },
    { id: 'r3', tr: 'ev', deleted: true },
    { id: 'r4', tr: 'kedi', deleted: false },
    { id: 'same', tr: 'su', deleted: false }
  ];
  assert.deepEqual(findDuplicateWords(local, remote).map(w => w.id), ['l1', 'l2']);
});
