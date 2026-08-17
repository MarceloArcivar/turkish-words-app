# sync-engine.md

Covers auth, sync, and answer matching — the three places this app can quietly
corrupt itself.

## 1. The four rules

Most homemade sync breaks because one of these is missing.

1. **Device-generated UUIDs.** `crypto.randomUUID()`. Never the Turkish word,
   never autoincrement.
2. **Server-owned `updated_at`.** Set by a Postgres trigger, never by the
   device. Clock skew otherwise decides conflicts.
3. **Tombstones, not deletes.** `deleted = true`. A real delete on one device
   is invisible to the others, which cheerfully resurrect the row.
4. **A watermark.** `last_synced_at` in `meta`. Pull rows newer than it, push
   rows marked dirty, advance it.

## 2. Auth — magic link only

```js
await supabase.auth.signInWithOtp({
  email,
  options: { emailRedirectTo: window.location.origin }
});
```

The owner enters their email, receives a link, taps it, and the session is
established. No password exists, so none can be stolen or reused.

Supabase stores a refresh token and renews it silently on each app open, so in
practice this is once per device, not once per few weeks.

**Caveat that matters:** on iOS, that token lives in browser storage subject to
the same seven-day eviction as the word database. Home Screen install protects
both. Without it, the app logs itself out and loses local data.

If the redirect opens in Safari rather than the installed app, the session
lands in the wrong storage bucket. Test the full flow on a real iPhone before
declaring auth done — this is the single most likely thing to go wrong in
Phase 3.

Revocation is handled in the Supabase dashboard, which lists active sessions
per user. That is the answer for a lost or sold device. Do not build device
registration or new-device alerts: a login already requires access to the
owner's inbox, so such an alert can only fire when the inbox is already
compromised, which is the one case where it cannot help.

## 3. Sync algorithm

Push first, then pull.

```js
export async function sync() {
  if (!navigator.onLine) return { skipped: 'offline' };
  const session = await getSession();
  if (!session) return { skipped: 'unauthenticated' };

  await pushDirty('words');
  await pushDirty('cards');
  await pullSince('words');
  await pullSince('cards');
  await advanceWatermark();
}
```

**Push.** Select rows where `dirty === 1`. Strip `dirty` — it does not exist
server-side. Upsert in chunks of 500 with `returning: 'representation'`. The
server trigger sets `updated_at`; write the returned rows back to Dexie with
that authoritative value and set `dirty = 0`.

Words before cards, always. A card whose `word_id` has not arrived violates
the foreign key.

**Pull.** Select rows where `updated_at >= last_synced_at`. Use `>=`, not `>`:
re-pulling a row is harmless because the upsert is idempotent, whereas missing
one because two rows shared a timestamp loses data silently.

For each pulled row: if the local row is `dirty`, **skip it** — it changed
during this sync and will push next round. Otherwise upsert into Dexie with
`dirty = 0`.

**Watermark.** Set `last_synced_at` to the maximum `updated_at` across
everything pulled and pushed back. If nothing came back, leave it unchanged —
re-checking the same window next time costs nothing.

## 4. Conflicts

Last write wins on server `updated_at`. Whole row, not per field.

Not academically correct. For one person on three devices it is right almost
always, and the failure mode is a card sitting at level 3 instead of level 4 —
recoverable by answering it once. Do not build anything cleverer. CRDTs and
per-field merges are where side projects go to die.

## 5. When to sync

- On app open, after auth resolves.
- On `visibilitychange` when the document becomes visible, debounced to at most
  once per 60 seconds.
- After a review session completes.
- After adding or editing a word.
- Manual pull-to-refresh on the Words screen.

**Never block the UI on any of these.** Fire and forget. Log failures; do not
surface them unless the user explicitly asked for a sync.

## 6. Offline

Everything works. Dirty rows accumulate. On reconnect, `online` fires and sync
runs. There is no queue to build — the `dirty` flag *is* the queue, which is
why it is indexed.

Show a small, unobtrusive indicator when there are unsynced changes. Not a
warning; the app is working as designed.

## 7. First sync on a new device

An empty Dexie with `last_synced_at` unset pulls everything. For a few
thousand cards this is fast. Paginate at 1000 rows to be safe, and show a
one-time progress state rather than an empty word list, which looks like data
loss.

---

# Answer matching (`matcher.js`)

Also pure. Gets its own section here because it is the other place the app can
feel broken while being technically correct.

## 8. Normalisation

Applied to both the typed answer and every accepted answer before comparison.

```js
export function normalise(s) { ... }
```

1. Trim, collapse internal whitespace.
2. Lowercase with `toLocaleLowerCase('tr')`.
3. Strip diacritics (see below).
4. Remove punctuation and apostrophes.
5. Strip leading English articles and the infinitive marker: `to `, `the `,
   `a `, `an `.

### The dotless i

Unicode NFD decomposition handles ç, ğ, ö, ş and ü — they are base letters plus
combining marks, so normalising to NFD and stripping the combining range works.

**It does not handle ı.** U+0131 is an atomic codepoint with no decomposition.
It survives NFD untouched, and `görüyorum` typed as `goruyorum` matches while
`ışık` typed as `isik` does not — an inconsistency that will look like a random
bug.

Map it explicitly:

```js
const TR_MAP = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'ş': 's', 'ç': 'c', 'ö': 'o', 'ü': 'u' };
```

Apply the map first, then NFD-strip whatever remains.

Note also that `'I'.toLowerCase()` gives `i` in JavaScript's default locale but
`ı` in Turkish. Using `toLocaleLowerCase('tr')` and then mapping both `ı` and
`i` to `i` makes this wash out — but only if the map runs after the lowercase.

## 9. Comparison

```js
export function checkAnswer(typed, accepted) {
  // accepted: the raw '|'-separated field
  // -> { result: 'correct' | 'typo' | 'wrong', matched, canonical }
}
```

Split `accepted` on `|`, normalise each. Then:

- Exact match on any alternative → `correct`.
- Levenshtein distance within threshold → `typo`.
- Otherwise → `wrong`.

Thresholds, by length of the accepted answer:

| Length | Allowed distance |
|---|---|
| 1–4 | 0 |
| 5–8 | 1 |
| 9+ | 2 |

Short words get no tolerance, because at four characters a one-character
difference is usually a different word.

Return the best result across all alternatives — an exact match on the second
alternative beats a typo match on the first.

## 10. Showing the difference

On a `typo` result, show what was typed against the canonical spelling with
differing characters highlighted. This is where the missing `ğ` gets learned.

Render both in a monospace face so the characters line up vertically. It is the
one place in the app where monospace earns its keep.

## 11. Matching tests

- `goruyorum` matches `görüyorum` → correct (diacritics stripped).
- `isik` matches `ışık` → correct (**the dotless i case — assert this one**).
- `to see` matches `see` and vice versa.
- `to watch` matches `to see|to watch` → correct.
- `gormek` matches `görmek` → correct.
- `germek` against `görmek` → typo (distance 1, length 6).
- `kedi` against `kedi` → correct; `kedy` against `kedi` → typo.
- `at` against `ad` → wrong (length 2, zero tolerance).
- Trailing whitespace and capitals never affect the result.
