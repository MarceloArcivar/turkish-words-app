// The rules of sync, as pure functions: which row wins, what gets pushed,
// how rows are shaped for the server and back, and where the pull cursor
// moves. No I/O and no clock — callers pass every time in. See docs/sync.md.
import { normalise } from './matcher.js';

export const PULL_OVERLAP_MS = 2 * 60 * 1000;

// Exactly the columns both sides share. Anything else on a row (user_id,
// synced_at, a stray field) is dropped in both directions, so the server
// never receives a column it would reject or one it owns.
export const COLUMNS = {
  words: ['id', 'tr', 'en', 'example', 'tags', 'created_at', 'updated_at', 'deleted'],
  cards: [
    'id', 'word_id', 'direction', 'level', 'due_at', 'last_reviewed_at', 'mastered_at',
    'correct_count', 'wrong_count', 'introduced_at', 'updated_at', 'deleted'
  ]
};

const TIMESTAMP_COLUMNS = ['created_at', 'updated_at'];
// Postgres "date" columns: one malformed value would fail a whole upsert batch.
const DATE_COLUMNS = ['due_at', 'last_reviewed_at', 'mastered_at', 'introduced_at'];

// Milliseconds since the epoch, or NaN. Never compare timestamps as strings:
// the app writes "…123Z", Postgres returns "…123456+00:00", and older Safari
// rejects fractions longer than three digits.
export function parseTime(ts) {
  if (typeof ts !== 'string' || !ts) return NaN;
  const cleaned = ts
    .trim()
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/([+-]\d{2})$/, '$1:00');
  return Date.parse(cleaned);
}

// The app's own format, "YYYY-MM-DDTHH:mm:ss.sssZ", or null if unreadable.
export function toIsoTime(ts) {
  const t = parseTime(ts);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function toDateOnly(value) {
  const match = typeof value === 'string' ? value.match(/^(\d{4}-\d{2}-\d{2})/) : null;
  return match ? match[1] : null;
}

function pick(table, row) {
  const out = {};
  for (const column of COLUMNS[table]) {
    if (row[column] !== undefined) out[column] = row[column];
  }
  out.deleted = Boolean(row.deleted);
  return out;
}

// What a missing field is sent as. Every row in a batch carries every
// column, so a gap never reaches the server as an unexpected null.
const SERVER_DEFAULTS = {
  words: { example: '', tags: '' },
  cards: { correct_count: 0, wrong_count: 0 }
};

export function toServerRow(table, row) {
  const out = pick(table, row);
  for (const column of COLUMNS[table]) {
    if (out[column] === undefined || out[column] === null) out[column] = SERVER_DEFAULTS[table][column] ?? null;
  }
  for (const column of TIMESTAMP_COLUMNS) {
    if (column in out) out[column] = toIsoTime(out[column]);
  }
  if (table === 'cards') {
    for (const column of DATE_COLUMNS) {
      if (column in out) out[column] = toDateOnly(out[column]);
    }
  }
  return out;
}

export function fromServerRow(table, row) {
  const out = pick(table, row);
  for (const column of TIMESTAMP_COLUMNS) {
    if (column in out) out[column] = toIsoTime(out[column]);
  }
  return out;
}

// Newest change wins. A tie keeps the local row — the same rule as the
// server's trigger, which ignores an update that isn't strictly newer.
export function pulledRowWins(local, remote) {
  if (!remote) return false;
  if (!local) return true;
  const remoteTime = parseTime(remote.updated_at);
  if (Number.isNaN(remoteTime)) return false;
  const localTime = parseTime(local.updated_at);
  if (Number.isNaN(localTime)) return true;
  return remoteTime > localTime;
}

// The rows a pull should write. localById maps id -> the local row (or is
// missing it). The same id can arrive twice — the cursor overlap, or two
// pages — so the newest copy of each is chosen first.
export function pickPulledWinners(localById, remoteRows) {
  const newestRemote = new Map();
  for (const row of remoteRows) {
    const seen = newestRemote.get(row.id);
    if (!seen || pulledRowWins(seen, row)) newestRemote.set(row.id, row);
  }
  return [...newestRemote.values()].filter(row => pulledRowWins(localById.get(row.id), row));
}

// Rows changed since the last successful push. With no push yet, everything.
export function rowsToPush(rows, lastPushAt) {
  const since = parseTime(lastPushAt);
  if (Number.isNaN(since)) return rows.slice();
  return rows.filter(row => parseTime(row.updated_at) > since);
}

// Where the next pull starts: the cursor minus an overlap, because rows
// committed in the same moment can become visible slightly out of order.
// null means pull everything.
export function pullSince(cursor, overlapMs = PULL_OVERLAP_MS) {
  const t = parseTime(cursor);
  return Number.isNaN(t) ? null : new Date(t - overlapMs).toISOString();
}

// The newest synced_at received, kept as the server wrote it.
export function nextCursor(rows, cursor) {
  let best = cursor ?? null;
  let bestTime = parseTime(best);
  for (const row of rows) {
    const t = parseTime(row.synced_at);
    if (!Number.isNaN(t) && (Number.isNaN(bestTime) || t > bestTime)) {
      best = row.synced_at;
      bestTime = t;
    }
  }
  return best;
}

function trKey(tr) {
  return normalise(String(tr || '').split('|')[0].trim());
}

// Local words to drop on a first sign-in because the account already has
// the same Turkish word. A row with the same id is the same word, not a
// duplicate, and deleted words on either side don't count.
export function findDuplicateWords(localWords, remoteWords) {
  const remoteIds = new Set(remoteWords.map(w => w.id));
  const remoteKeys = new Set(remoteWords.filter(w => !w.deleted).map(w => trKey(w.tr)));
  return localWords.filter(w => !w.deleted && !remoteIds.has(w.id) && remoteKeys.has(trKey(w.tr)));
}
