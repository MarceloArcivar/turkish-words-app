// wordstats.js — word-level counts for Today, Words and Progress. Pure
// functions only: no DOM, no db, no Date.now().
//
// A word has two cards, but people count words. Everything here reduces the
// pair to one answer per word, so the screens add up and agree.

import { LEVEL_NEW, LEVEL_MASTERED } from './scheduler.js';
import { parseTime } from './syncmerge.js';

export const BOXES = [1, 2, 3, 4, 5];
export const BOX_NEW = 0;
export const BOX_DONE = 6;

const SLIPPING_WRONG_COUNT = 3;
const SLIPPING_MAX_LEVEL = 2;

// No answer times are stored, so this is a fixed guess per card.
const SECONDS_PER_CARD = 20;

const CLASS_TAG = /^class-(\d{4}-\d{2}-\d{2})$/;

function bothCards(cards) {
  return [cards?.tr_to_en, cards?.en_to_tr].filter(Boolean);
}

// Recognition decides the box: it is the direction every word starts with,
// and production is locked behind it (scheduling-engine.md §7).
export function boxOf(cards) {
  if (bothCards(cards).some(c => c.level >= LEVEL_MASTERED)) return BOX_DONE;
  return cards?.tr_to_en?.level ?? LEVEL_NEW;
}

export function isSlipping(cards) {
  return bothCards(cards).some(
    c => (c.wrong_count || 0) >= SLIPPING_WRONG_COUNT && c.level <= SLIPPING_MAX_LEVEL
  );
}

export function countBoxes(words, cardsByWord) {
  const boxes = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let notMet = 0;
  let done = 0;
  words.forEach(w => {
    const box = boxOf(cardsByWord.get(w.id));
    if (box === BOX_NEW) notMet++;
    else if (box === BOX_DONE) done++;
    else boxes[box]++;
  });
  const learning = BOXES.reduce((sum, b) => sum + boxes[b], 0);
  return { boxes, learning, done, notMet };
}

export function hasTag(word, tag) {
  return String(word.tags || '')
    .split(',')
    .some(t => t.trim() === tag);
}

// The paste screen tags each import class-YYYY-MM-DD. The tag is editable,
// so anything that doesn't fit the pattern is simply not a class.
export function classDate(tag) {
  return tag.match(CLASS_TAG)?.[1] ?? null;
}

function classTags(word) {
  return String(word.tags || '')
    .split(',')
    .map(t => t.trim())
    .filter(classDate);
}

// Dates are written year first, so text order is date order.
function newestFirst(tags) {
  return [...new Set(tags)].sort().reverse();
}

// Sections for the Words list: newest class first, words with no class last.
// Someone reading a list expects each word once, so a word that came up in
// two classes goes under the newer one.
export function groupByClass(words) {
  const groups = new Map();
  words.forEach(w => {
    const tag = newestFirst(classTags(w))[0] ?? null;
    if (!groups.has(tag)) groups.set(tag, []);
    groups.get(tag).push(w);
  });
  const order = newestFirst([...groups.keys()].filter(Boolean));
  if (groups.has(null)) order.push(null);
  return order.map(tag => ({ tag, date: tag && classDate(tag), words: groups.get(tag) }));
}

// Totals per class, newest first. Unlike groupByClass, a word counts in every
// class it is tagged with, so a class keeps its full size.
export function classTotals(words, cardsByWord) {
  return newestFirst(words.flatMap(classTags)).map(tag => {
    const members = words.filter(w => hasTag(w, tag));
    return {
      tag,
      date: classDate(tag),
      count: members.length,
      started: members.filter(w => boxOf(cardsByWord.get(w.id)) !== BOX_NEW).length
    };
  });
}

// Words first mastered in the month of `today`. The second direction follows
// later and must not count the word again. A word that failed its six-month
// check keeps its old date but is no longer mastered, so it is left out.
export function masteredInMonth(words, cardsByWord, today) {
  const month = today.slice(0, 7);
  return words.filter(w => {
    const cards = cardsByWord.get(w.id);
    if (boxOf(cards) !== BOX_DONE) return false;
    const first = bothCards(cards)
      .filter(c => c.level >= LEVEL_MASTERED && c.mastered_at)
      .map(c => c.mastered_at)
      .sort()[0];
    return first?.slice(0, 7) === month;
  }).length;
}

export function latestClass(words, cardsByWord) {
  const [tag] = newestFirst(words.flatMap(classTags));
  if (!tag) return null;
  const members = words.filter(w => hasTag(w, tag));
  return {
    tag,
    date: classDate(tag),
    added: members.length,
    notMet: members.filter(w => boxOf(cardsByWord.get(w.id)) === BOX_NEW).length
  };
}

// The next day anything falls due, in words rather than cards.
export function nextDue(cards, today) {
  const future = cards.filter(c => c.level >= 1 && c.level <= 6 && c.due_at && c.due_at > today);
  if (future.length === 0) return null;
  const date = future.reduce((min, c) => (c.due_at < min ? c.due_at : min), future[0].due_at);
  const count = new Set(future.filter(c => c.due_at === date).map(c => c.word_id)).size;
  return { count, inDays: daysBetween(today, date) };
}

export function estimateMinutes(cardCount) {
  return Math.max(1, Math.round((cardCount * SECONDS_PER_CARD) / 60));
}

// UTC on both sides, so a clock change can't add or lose a day.
function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

// Progress splits the boxes in two: 1–2 are still being learnt by recognition,
// 3–5 are typed from memory, which is what "known" means to the learner.
export function wordProgress(words, cardsByWord) {
  const { boxes, done, notMet } = countBoxes(words, cardsByWord);
  const learning = boxes[1] + boxes[2];
  const known = boxes[3] + boxes[4] + boxes[5];
  return { total: words.length, learning, known, mastered: done, notMet, started: learning + known + done };
}

// "late February" is as precise as a forecast of two months deserves.
export function monthPart(dateStr) {
  const day = Number(dateStr.slice(8, 10));
  if (day <= 10) return 'early';
  if (day <= 20) return 'mid';
  return 'late';
}

// The line under Progress's week. New words only come in while fewer than
// reviewTarget cards are due (buildSession), so the line says which side of
// that the learner is on.
export function reviewHint({ week, notMet, reviewTarget }) {
  const today = week[0]?.count ?? 0;
  const parts = [];
  if (today > 0 && week.every(d => d.count <= today)) parts.push('Today is your heaviest day.');
  if (notMet > 0) {
    const waiting = `${notMet} ${notMet === 1 ? 'is' : 'are'} waiting.`;
    parts.push(
      today >= reviewTarget
        ? `Once it's under ${reviewTarget}, new words start coming in again: ${waiting}`
        : `New words join your next review: ${waiting}`
    );
  }
  return parts.join(' ');
}

// Words created in [startMs, endMs). The caller works out the local month,
// which keeps the clock and the time zone out of here.
export function addedBetween(words, startMs, endMs) {
  return words.filter(w => {
    const t = parseTime(w.created_at);
    return t >= startMs && t < endMs;
  }).length;
}

// The streak is kept as 'YYYY-MM-DD:N', the last day studied and the run so
// far, in the same shape as new_introduced_today.
function readStreak(raw) {
  const [date, count] = String(raw || '').split(':');
  return { date: date || null, count: Number(count) || 0 };
}

export function bumpStreak(raw, today) {
  const { date, count } = readStreak(raw);
  if (date === today) return `${today}:${count}`;
  return `${today}:${date && daysBetween(date, today) === 1 ? count + 1 : 1}`;
}

// A streak survives until the end of the day after the last one studied, so
// it isn't shown as broken in the morning before the day's review.
export function currentStreak(raw, today) {
  const { date, count } = readStreak(raw);
  if (!date) return 0;
  const gap = daysBetween(date, today);
  return gap === 0 || gap === 1 ? count : 0;
}
