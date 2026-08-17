import Dexie from 'https://esm.sh/dexie@4';

export const db = new Dexie('turkish-trainer');

db.version(1).stores({
  words: 'id, updated_at, dirty, deleted',
  cards: 'id, word_id, direction, level, due_at, updated_at, dirty, deleted, [level+due_at]',
  meta:  'key'
});

function nowIso() {
  return new Date().toISOString();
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
    deleted: false,
    dirty: 1
  };
}

export async function addWord({ tr, en, example = '', tags = '' }) {
  const id = crypto.randomUUID();
  const timestamp = nowIso();
  const word = {
    id,
    tr: tr.trim(),
    en: en.trim(),
    example: example.trim(),
    tags: tags.trim(),
    created_at: timestamp,
    updated_at: timestamp,
    deleted: false,
    dirty: 1
  };
  await db.transaction('rw', db.words, db.cards, async () => {
    await db.words.add(word);
    await db.cards.bulkAdd([newCard(id, 'tr_to_en'), newCard(id, 'en_to_tr')]);
  });
  return word;
}

export async function updateWord(id, { tr, en, example = '', tags = '' }) {
  await db.words.update(id, {
    tr: tr.trim(),
    en: en.trim(),
    example: example.trim(),
    tags: tags.trim(),
    updated_at: nowIso(),
    dirty: 1
  });
}

// Tombstone, never a real delete — see CLAUDE.md non-negotiable 5. Cascades
// to both cards manually since there is no foreign-key trigger locally.
export async function softDeleteWord(id) {
  const updated_at = nowIso();
  await db.transaction('rw', db.words, db.cards, async () => {
    await db.words.update(id, { deleted: true, updated_at, dirty: 1 });
    const cards = await db.cards.where('word_id').equals(id).toArray();
    await Promise.all(cards.map(c => db.cards.update(c.id, { deleted: true, updated_at, dirty: 1 })));
  });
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
export async function saveCard(card) {
  await db.cards.put(card);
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
