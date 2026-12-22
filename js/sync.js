// Two-way sync between Dexie and Supabase, only while signed in. The UI
// never waits on any of this: it reads and writes Dexie, and sync runs
// beside it, fire-and-forget. The rules (which row wins, what is pushed,
// the cursor) are the pure functions in syncmerge.js. See docs/sync.md.
import * as remote from './supabase.js';
import {
  allRows,
  applyPulledRows,
  countLiveWords,
  deleteMetaKeys,
  eraseLocalWordsForAccountSwitch,
  getMeta,
  hardDeleteWords,
  onLocalWrite,
  setMetaValue
} from './db.js';
import { findDuplicateWords, fromServerRow, nextCursor, pullSince, rowsToPush, toServerRow } from './syncmerge.js';

const LAST_PUSH = 'sync_last_push_at';
const CURSOR = 'sync_pull_cursor';
const LAST_SUCCESS = 'sync_last_success_at';
const OWNER = 'local_owner_user_id';

// Words before cards, both ways: a card should never arrive before its word.
const TABLES = ['words', 'cards'];
const BATCH_SIZE = 500;
const WRITE_DEBOUNCE_MS = 3000;

// A failed server call, carrying whether it failed for lack of a network.
function syncError({ error, offline }) {
  return Object.assign(new Error(error), { offline: Boolean(offline) });
}

function isOffline(error) {
  return error?.offline ?? !navigator.onLine;
}

// What the account block shows. kind is one of: signed-out, idle, syncing,
// offline, error, decision. decision (when kind is 'decision') is
// { type: 'upload', count, skipped } or { type: 'other-account', unsynced }.
let state = { kind: 'signed-out', user: null, lastSyncedAt: null, error: null, decision: null };
const stateListeners = new Set();
const dataListeners = new Set();

let user = null;
let running = null;
let again = false;
let debounceTimer = null;
let started = false;

function setState(patch) {
  state = { ...state, ...patch };
  stateListeners.forEach(callback => callback(state));
}

export function getSyncState() {
  return state;
}

// callback(state) on every change. Returns an unsubscribe function.
export function onSyncState(callback) {
  stateListeners.add(callback);
  return () => stateListeners.delete(callback);
}

// callback() after a pull has changed rows in Dexie, so a screen can redraw.
export function onSyncedData(callback) {
  dataListeners.add(callback);
  return () => dataListeners.delete(callback);
}

async function unsyncedRowCount(lastPushAt) {
  let n = 0;
  for (const table of TABLES) n += rowsToPush(await allRows(table), lastPushAt).length;
  return n;
}

// Pushes only what changed since the last successful push. The watermark is
// when this push *started*, so an edit made while it runs goes next time.
async function push() {
  const meta = await getMeta();
  const startedAt = new Date().toISOString();
  for (const table of TABLES) {
    const rows = rowsToPush(await allRows(table), meta[LAST_PUSH]).map(row => toServerRow(table, row));
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const result = await remote.upsertRows(table, rows.slice(i, i + BATCH_SIZE));
      if (result.error) throw syncError(result);
    }
  }
  await setMetaValue(LAST_PUSH, startedAt);
}

// The cursor only moves once both tables have been written, so a failure
// part-way repeats the pull rather than skipping rows.
async function pull() {
  const meta = await getMeta();
  const since = pullSince(meta[CURSOR]);
  let cursor = meta[CURSOR] ?? null;
  let changed = 0;
  for (const table of TABLES) {
    const result = await remote.fetchChangedRows(table, since);
    if (result.error) throw syncError(result);
    changed += await applyPulledRows(table, result.rows.map(row => fromServerRow(table, row)));
    cursor = nextCursor(result.rows, cursor);
  }
  if (cursor) await setMetaValue(CURSOR, cursor);
  if (changed) dataListeners.forEach(callback => callback());
}

async function finishSuccessfully() {
  const at = new Date().toISOString();
  await setMetaValue(LAST_SUCCESS, at);
  setState({ kind: 'idle', lastSyncedAt: at, error: null });
}

async function syncOnce() {
  if (!user || state.decision) return;
  if (!navigator.onLine) {
    setState({ kind: 'offline' });
    return;
  }
  setState({ kind: 'syncing' });

  const meta = await getMeta();
  const owner = meta[OWNER];

  if (owner && owner !== user.id) {
    const unsynced = await unsyncedRowCount(meta[LAST_PUSH]);
    setState({ kind: 'decision', decision: { type: 'other-account', unsynced } });
    return;
  }

  if (!owner) {
    if ((await countLiveWords()) === 0) {
      // Nothing of this device's to upload. Starting the push watermark now
      // keeps leftover tombstones from words never on the server from going up.
      await setMetaValue(LAST_PUSH, new Date().toISOString());
      await deleteMetaKeys([CURSOR]);
      await pull();
      await setMetaValue(OWNER, user.id);
      await finishSuccessfully();
      return;
    }
    // Pull first, but only into memory: nothing is written until you choose
    // Upload, so "Not now" really changes nothing.
    const result = await remote.fetchChangedRows('words', null);
    if (result.error) throw syncError(result);
    const local = await allRows('words');
    const skipped = findDuplicateWords(local, result.rows).length;
    const count = local.filter(w => !w.deleted).length - skipped;
    setState({ kind: 'decision', decision: { type: 'upload', count, skipped } });
    return;
  }

  await push();
  await pull();
  await finishSuccessfully();
}

// Runs a sync now, or once more after the one in progress. Never two at
// once. Resolves when done; errors only ever reach the status line.
export function requestSync() {
  if (!user) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        try {
          await syncOnce();
        } catch (error) {
          if (!user) return;
          setState(isOffline(error) ? { kind: 'offline', error: null } : { kind: 'error', error: error.message || 'Something went wrong.' });
          return;
        }
      } while (again && user);
    } finally {
      running = null;
    }
  })();
  return running;
}

function scheduleSoon() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(requestSync, WRITE_DEBOUNCE_MS);
}

async function setUser(next) {
  if ((next?.id ?? null) === (user?.id ?? null)) {
    if (next) user = next;
    return;
  }
  user = next;
  if (!user) {
    clearTimeout(debounceTimer);
    setState({ kind: 'signed-out', user: null, error: null, decision: null });
    return;
  }
  const meta = await getMeta();
  setState({ kind: 'idle', user, error: null, decision: null, lastSyncedAt: meta[LAST_SUCCESS] ?? null });
  requestSync();
}

// Called once, after the first render. Reads the stored session without the
// network, then follows sign-ins and sign-outs from here on.
export async function startSync() {
  if (started) return;
  started = true;
  onLocalWrite(scheduleSoon);
  remote.onAuthChange(next => {
    setUser(next);
  });
  await setUser(await remote.getUser());
}

export async function signIn(email, password) {
  const result = await remote.signIn(email, password);
  if (result.user) await setUser(result.user);
  return result;
}

// Tries a final push, then signs out. Never deletes a word, and the device
// keeps its owner, so the same account picks up where it left off.
// Resolves to { warning } when changes had to stay behind.
export async function signOut() {
  const leaving = user;
  user = null;
  clearTimeout(debounceTimer);
  if (running) await running;

  let warning = null;
  const meta = await getMeta();
  if (leaving && meta[OWNER] === leaving.id && !state.decision) {
    if ((await unsyncedRowCount(meta[LAST_PUSH])) > 0 && navigator.onLine) {
      try {
        await push();
      } catch {
        // Counted below; the changes stay on the device.
      }
    }
    const left = await unsyncedRowCount((await getMeta())[LAST_PUSH]);
    if (left > 0) {
      warning = `${left} change${left === 1 ? '' : 's'} ${left === 1 ? "isn't" : "aren't"} synced yet. They'll stay on this device and sync next time you sign in.`;
    }
  }

  await remote.signOut();
  setState({ kind: 'signed-out', user: null, error: null, decision: null });
  return { warning };
}

// First sign-in, "Upload". The account's words are fetched again rather
// than reused from when the question was asked, since it may have changed.
export async function acceptUpload() {
  if (!user || state.decision?.type !== 'upload') return;
  setState({ kind: 'syncing' });
  try {
    const result = await remote.fetchChangedRows('words', null);
    if (result.error) throw syncError(result);
    const duplicates = findDuplicateWords(await allRows('words'), result.rows);
    await hardDeleteWords(duplicates.map(w => w.id));
    // Everything left on the device goes up: pushed before anything is
    // pulled, so only this device's own rows are sent.
    await deleteMetaKeys([LAST_PUSH, CURSOR]);
    await push();
    await setMetaValue(OWNER, user.id);
    await pull();
    setState({ decision: null });
    await finishSuccessfully();
  } catch (error) {
    // The question stays, so Upload can be pressed again.
    setState({
      kind: 'decision',
      error: isOffline(error) ? "Can't reach the server. Are you online?" : error.message || 'Something went wrong.'
    });
  }
}

// Different account, "Erase and continue": this device's copy of the other
// account goes, then the signed-in account is pulled.
export async function eraseAndContinue() {
  if (!user || state.decision?.type !== 'other-account') return;
  await eraseLocalWordsForAccountSwitch();
  dataListeners.forEach(callback => callback());
  setState({ decision: null });
  await requestSync();
}

// "Not now" and "Cancel": sign out, change nothing on the device.
export async function declineAndSignOut() {
  user = null;
  clearTimeout(debounceTimer);
  if (running) await running;
  await remote.signOut();
  setState({ kind: 'signed-out', user: null, error: null, decision: null });
}
