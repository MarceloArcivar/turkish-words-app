import Dexie from 'https://esm.sh/dexie@4.4.7';
import { normalise } from './matcher.js';
import { pickPulledWinners } from './syncmerge.js';
import { bumpStreak } from './wordstats.js';

export const db = new Dexie('turkish-trainer');

db.version(1).stores({
  words: 'id, updated_at, deleted',
  cards: 'id, word_id, direction, level, due_at, updated_at, deleted, [level+due_at]',
  meta:  'key'
});

function nowIso() {
  return new Date().toISOString();
}

// Your own edits tell sync to run soon. Rows written by a pull don't
// (applyPulledRows), or every pull would set off another sync.
const writeListeners = new Set();

export function onLocalWrite(callback) {
  writeListeners.add(callback);
  return () => writeListeners.delete(callback);
}

function notifyWrite() {
  writeListeners.forEach(callback => callback());
}

function newCard(wordId, direction) {
  return {
    id: crypto.randomUUID(),
    word_id: wordId,
    direction,
    level: 0,
    due_at: null,
    last_reviewed_at: null,
    mastered_at: null,
    correct_count: 0,
    wrong_count: 0,
    introduced_at: null,
    updated_at: nowIso(),
    deleted: false
  };
}

function newWord({ tr, en, example = '', tags = '' }) {
  const timestamp = nowIso();
  return {
    id: crypto.randomUUID(),
    tr: tr.trim(),
    en: en.trim(),
    example: example.trim(),
    tags: tags.trim(),
    created_at: timestamp,
    updated_at: timestamp,
    deleted: false
  };
}

// One transaction for the whole list, so a failure part-way leaves nothing
// behind rather than half a class.
export async function addWords(entries) {
  const words = entries.map(newWord);
  const cards = words.flatMap(w => [newCard(w.id, 'tr_to_en'), newCard(w.id, 'en_to_tr')]);
  await db.transaction('rw', db.words, db.cards, async () => {
    await db.words.bulkAdd(words);
    await db.cards.bulkAdd(cards);
  });
  notifyWrite();
  return words;
}

export async function addWord(entry) {
  const [word] = await addWords([entry]);
  return word;
}

export async function updateWord(id, { tr, en, example = '', tags = '' }) {
  await db.words.update(id, {
    tr: tr.trim(),
    en: en.trim(),
    example: example.trim(),
    tags: tags.trim(),
    updated_at: nowIso()
  });
  notifyWrite();
}

// Tombstone, never a real delete — see CLAUDE.md non-negotiable 4. Cascades
// to both cards manually since there is no foreign-key trigger locally.
export async function softDeleteWord(id) {
  const updated_at = nowIso();
  await db.transaction('rw', db.words, db.cards, async () => {
    await db.words.update(id, { deleted: true, updated_at });
    const cards = await db.cards.where('word_id').equals(id).toArray();
    await Promise.all(cards.map(c => db.cards.update(c.id, { deleted: true, updated_at })));
  });
  notifyWrite();
}

export async function listWords() {
  const words = await db.words.toArray();
  return words.filter(w => !w.deleted).sort((a, b) => (a.tr < b.tr ? -1 : 1));
}

export async function getWord(id) {
  return db.words.get(id);
}

export async function getCardsForWord(wordId) {
  return db.cards.where('word_id').equals(wordId).toArray();
}

export async function listCards() {
  const cards = await db.cards.toArray();
  return cards.filter(c => !c.deleted);
}

export async function getMeta() {
  const rows = await db.meta.toArray();
  const meta = {};
  rows.forEach(r => {
    meta[r.key] = r.value;
  });
  return meta;
}

export async function setMetaValue(key, value) {
  await db.meta.put({ key, value });
}

// scheduler.js returns whole new card objects (never mutates), so a full
// put — not a partial update — is the natural way to persist its result.
// The stamp happens here rather than in the scheduler, which stays pure;
// without it a review would never look newer than the copy on the server.
export async function saveCard(card) {
  await db.cards.put({ ...card, updated_at: nowIso() });
  notifyWrite();
}

function firstAlt(field) {
  return String(field || '').split('|')[0].trim();
}

function trKey(tr) {
  return normalise(firstAlt(tr));
}

// Full local dataset in the shape backup.js expects: one row per word with
// its two cards attached, so a CSV export can restore progress, not just content.
export async function exportBackupRows() {
  const [words, cards] = await Promise.all([listWords(), listCards()]);
  const cardsByWord = new Map();
  cards.forEach(c => {
    if (!cardsByWord.has(c.word_id)) cardsByWord.set(c.word_id, {});
    cardsByWord.get(c.word_id)[c.direction] = c;
  });
  return words.map(w => {
    const wordCards = cardsByWord.get(w.id) || {};
    return {
      tr: w.tr,
      en: w.en,
      example: w.example,
      tags: w.tags,
      trToEnCard: wordCards.tr_to_en || null,
      enToTrCard: wordCards.en_to_tr || null
    };
  });
}

// Matches an import row against existing words by canonical Turkish key,
// so a bulk upload can flag duplicates rather than silently double-adding.
export async function findWordByTr(tr) {
  const words = await listWords();
  const key = trKey(tr);
  return words.find(w => trKey(w.tr) === key) || null;
}

function cardProgress(level, due_at, mastered_at) {
  if (level === null || level === undefined) return {};
  return {
    level,
    due_at: due_at || null,
    mastered_at: mastered_at || null,
    updated_at: nowIso()
  };
}

// Adds a brand-new word, applying any level/due_at carried in the import
// row (a restored backup) instead of always starting both cards at level 0.
export async function importNewWord({
  tr, en, example, tags,
  levelTrToEn, dueTrToEn, masteredAtTrToEn,
  levelEnToTr, dueEnToTr, masteredAtEnToTr
}) {
  const word = await addWord({ tr, en, example, tags });
  const cards = await getCardsForWord(word.id);
  const trCard = cards.find(c => c.direction === 'tr_to_en');
  const enCard = cards.find(c => c.direction === 'en_to_tr');
  await Promise.all([
    levelTrToEn !== null && levelTrToEn !== undefined
      ? db.cards.update(trCard.id, cardProgress(levelTrToEn, dueTrToEn, masteredAtTrToEn))
      : Promise.resolve(),
    levelEnToTr !== null && levelEnToTr !== undefined
      ? db.cards.update(enCard.id, cardProgress(levelEnToTr, dueEnToTr, masteredAtEnToTr))
      : Promise.resolve()
  ]);
  notifyWrite();
  return word;
}

// Overwrites an existing word's content and, when the import row carries
// progress, its cards' level/due_at — the "replace" side of the duplicate
// prompt during a bulk import.
export async function overwriteWordWithImportRow(existingId, {
  tr, en, example, tags,
  levelTrToEn, dueTrToEn, masteredAtTrToEn,
  levelEnToTr, dueEnToTr, masteredAtEnToTr
}) {
  await updateWord(existingId, { tr, en, example, tags });
  const cards = await getCardsForWord(existingId);
  const trCard = cards.find(c => c.direction === 'tr_to_en');
  const enCard = cards.find(c => c.direction === 'en_to_tr');
  await Promise.all([
    levelTrToEn !== null && levelTrToEn !== undefined
      ? db.cards.update(trCard.id, cardProgress(levelTrToEn, dueTrToEn, masteredAtTrToEn))
      : Promise.resolve(),
    levelEnToTr !== null && levelEnToTr !== undefined
      ? db.cards.update(enCard.id, cardProgress(levelEnToTr, dueEnToTr, masteredAtEnToTr))
      : Promise.resolve()
  ]);
  notifyWrite();
}

// A full, permanent wipe — not a tombstone. This is the "start over" escape
// hatch, distinct from softDeleteWord which only removes one word.
export async function deleteAllData() {
  await db.transaction('rw', db.words, db.cards, db.meta, async () => {
    await db.words.clear();
    await db.cards.clear();
    await db.meta.clear();
  });
  notifyWrite();
}

// --- Sync's side of the database (js/sync.js). ---

export const SYNC_META_KEYS = ['sync_last_push_at', 'sync_pull_cursor', 'sync_last_success_at', 'local_owner_user_id'];

// Every row, tombstones included: a deletion has to sync like any edit.
export async function allRows(table) {
  return db[table].toArray();
}

export async function countLiveWords() {
  return (await listWords()).length;
}

export async function deleteMetaKeys(keys) {
  await db.meta.bulkDelete(keys);
}

// Rows from the server. The newest-wins decision is the pure one in
// syncmerge.js; writing happens in one transaction so a concurrent local
// edit can't slip between the read and the write. Returns how many changed.
export async function applyPulledRows(table, rows) {
  if (!rows.length) return 0;
  return db.transaction('rw', db[table], async () => {
    const existing = await db[table].bulkGet(rows.map(r => r.id));
    const localById = new Map(existing.filter(Boolean).map(r => [r.id, r]));
    const winners = pickPulledWinners(localById, rows);
    if (winners.length) await db[table].bulkPut(winners);
    return winners.length;
  });
}

// A real delete, not a tombstone, and only ever for words being skipped on
// a first sign-in because the account already has the same word. They have
// never been on the server, so a tombstone would only upload a junk row.
// The owner agreed to this exception to non-negotiable 2.
export async function hardDeleteWords(wordIds) {
  if (!wordIds.length) return;
  await db.transaction('rw', db.words, db.cards, async () => {
    await db.words.bulkDelete(wordIds);
    await db.cards.where('word_id').anyOf(wordIds).delete();
  });
}

// Switching to a different account on this device: words, cards and sync
// state go; the backup date and the daily new-card count stay, being
// about this device rather than the account.
export async function eraseLocalWordsForAccountSwitch() {
  await db.transaction('rw', db.words, db.cards, db.meta, async () => {
    await db.words.clear();
    await db.cards.clear();
    await db.meta.bulkDelete(SYNC_META_KEYS);
  });
}

// The day streak on Progress. Meta never syncs, so each device keeps its own.
// Written once a day at most: later answers leave the value as it is.
export async function recordStudyDay(today) {
  const meta = await getMeta();
  const next = bumpStreak(meta.review_streak, today);
  if (next !== meta.review_streak) await setMetaValue('review_streak', next);
}

export async function bumpIntroducedToday(today) {
  const meta = await getMeta();
  let count = 0;
  const raw = meta.new_introduced_today;
  if (raw) {
    const [date, c] = raw.split(':');
    if (date === today) count = Number(c) || 0;
  }
  await setMetaValue('new_introduced_today', `${today}:${count + 1}`);
}
