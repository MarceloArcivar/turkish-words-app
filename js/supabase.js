// The only file that talks to Supabase. Everything else in the app reads and
// writes Dexie; this backend is optional and the app must behave exactly the
// same when it is unreachable or the user is signed out.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

// Pinned exactly, and listed in sw.js's allowlist — see docs/vendor.md.
const LIBRARY_URL = 'https://esm.sh/@supabase/supabase-js@2.121.0?bundle';

// Named explicitly so getUser() can still read the stored session when the
// library itself can't be loaded (offline before it was ever cached).
const STORAGE_KEY = 'vocab-supabase-auth';

let clientPromise = null;

// Loaded lazily with import() rather than a static import: a static import
// that fails would stop the whole module graph, taking Today and Review down
// with it. This way a missing library only affects the sign-in section.
function getClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      let createClient;
      try {
        ({ createClient } = await import(LIBRARY_URL));
      } catch (error) {
        // A failed load is retried next time instead of being remembered forever.
        clientPromise = null;
        throw error;
      }
      return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          storageKey: STORAGE_KEY,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false
        }
      });
    })();
  }
  return clientPromise;
}

function isNetworkError(error) {
  return error?.name === 'AuthRetryableFetchError' || error instanceof TypeError || /fetch|network/i.test(error?.message ?? '');
}

function friendlyMessage(error) {
  if (isNetworkError(error)) return "Can't reach the server. Are you online?";
  if (error?.code === 'invalid_credentials' || /invalid login credentials/i.test(error?.message ?? '')) {
    return 'Wrong email or password.';
  }
  return error?.message || 'Something went wrong.';
}

function storedUser() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY))?.user ?? null;
  } catch {
    return null;
  }
}

// Returns { user } or { error } — never throws, so callers in the UI don't
// need their own try/catch around a network call.
export async function signIn(email, password) {
  try {
    const client = await getClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) return { error: friendlyMessage(error) };
    return { user: data.user };
  } catch (error) {
    return { error: friendlyMessage(error) };
  }
}

// Signing out must work offline too: scope 'local' clears this device's
// session without needing the server to acknowledge it.
export async function signOut() {
  try {
    const client = await getClient();
    await client.auth.signOut({ scope: 'local' });
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

// Reads the session stored on this device — no network round-trip, so
// "Signed in as…" still shows offline. An expired token that can't be
// refreshed offline is still reported as signed in; the server is the one
// that decides when it's used.
export async function getUser() {
  try {
    const client = await getClient();
    const { data, error } = await client.auth.getSession();
    if (data?.session) return data.session.user;
    if (error && isNetworkError(error)) return storedUser();
    return null;
  } catch {
    return storedUser();
  }
}

// callback(user | null) on sign-in, sign-out and token refresh. Returns an
// unsubscribe function. If the library can't load, it never fires.
export function onAuthChange(callback) {
  let subscription = null;
  let cancelled = false;
  (async () => {
    try {
      const client = await getClient();
      if (cancelled) return;
      // Supabase warns against awaiting its own calls inside this callback,
      // so it only hands the user on.
      subscription = client.auth.onAuthStateChange((_event, session) => callback(session?.user ?? null)).data.subscription;
    } catch {
      // Library unavailable: there is no session to watch.
    }
  })();
  return () => {
    cancelled = true;
    subscription?.unsubscribe();
  };
}

// Rows as the server stores them: sync.js shapes them both ways with
// syncmerge.js. Each call returns { … } or { error, offline } and never throws.
const PAGE_SIZE = 1000;

function failure(error) {
  return { error: friendlyMessage(error), offline: isNetworkError(error) };
}

// Insert or update by id. The server fills user_id and synced_at, and its
// trigger ignores an update that isn't newer than the stored row.
export async function upsertRows(table, rows) {
  try {
    const client = await getClient();
    const { error } = await client.from(table).upsert(rows, { onConflict: 'id' });
    return error ? failure(error) : {};
  } catch (error) {
    return failure(error);
  }
}

// Every row with synced_at after `since` (or every row, when since is null),
// oldest first, a page at a time. New writes land at the end of that order,
// so paging by offset can't skip one.
export async function fetchChangedRows(table, since) {
  try {
    const client = await getClient();
    const rows = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = client
        .from(table)
        .select('*')
        .order('synced_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (since) query = query.gt('synced_at', since);
      const { data, error } = await query;
      if (error) return failure(error);
      rows.push(...data);
      if (data.length < PAGE_SIZE) return { rows };
    }
  } catch (error) {
    return failure(error);
  }
}
