# sync.md

Two-way sync between this device's Dexie database and Supabase, so the same
words and progress appear on every device you sign in on. Code:
`js/sync.js` (the engine), `js/syncmerge.js` (the rules, pure and unit
tested), `js/supabase.js` (the only file that talks to the server).

## 1. Local-first, sign-in optional

The app never needs an account. Every screen reads and writes Dexie, offline
or not, signed in or not. Signing in adds one thing: rows are copied to and
from your account in the background. Signing out removes one thing: that
copying. It never deletes words from the device.

    UI  ->  Dexie  <-  js/sync.js  ->  js/supabase.js  ->  Supabase

No screen waits on sync. A sync is fire-and-forget, and its only output is
the status line in the account block (Progress tab, "Your data").

## 2. When sync runs

Only while signed in, and never two at once (a trigger during a sync queues
exactly one more run):

- after the first screen has rendered on app start;
- when the app becomes visible again (`visibilitychange`);
- on the `online` event (and `offline`, which just updates the status);
- about 3 seconds after your own edits, debounced: adding, editing,
  deleting, reviewing, practising, pasting a list, importing a CSV;
- from the **Sync now** button.

A sync is a push, then a pull.

## 3. Push

Sends every row whose `updated_at` is later than `sync_last_push_at`, words
before cards, upserted by `id` in batches of 500. Tombstones (`deleted =
true`) go up like any other change.

Each row is shaped by `toServerRow()`. It carries exactly the shared columns,
never `user_id` (the server fills it from the session) or `synced_at` (a
server trigger sets it). The four card date fields are sent as `YYYY-MM-DD`,
and a value that isn't a date is sent as null, so one bad CSV value can't
fail a whole batch.

`sync_last_push_at` is set to when the push **started**, and only once every
batch has succeeded. An edit made while a push is running is pushed next
time. A push that fails part-way is repeated whole, which is safe because the
server ignores an update that isn't newer.

For this to work, **every write to words or cards must set `updated_at` to
now**. That includes `saveCard()`, which stores the scheduler's result.

## 4. Pull and the cursor

Asks for every row whose `synced_at` is later than `sync_pull_cursor` minus
two minutes, words before cards, oldest first, 1,000 a page. The overlap
exists because rows committed at almost the same moment can become visible
slightly out of order. Rows seen twice are harmless (section 5).

The cursor moves to the newest `synced_at` received, stored exactly as the
server wrote it, and only after both tables have been written locally. A
missing cursor means "pull everything".

Pulled rows lose `user_id` and `synced_at`, and their timestamps are rewritten
in the app's own format (`…Z`), before they reach Dexie. Pulled rows don't
count as your edits, so they don't trigger another sync.

## 5. Which row wins

**The newest `updated_at` wins.** It is the same rule on both sides:

- **On the server:** a trigger ignores an update whose `updated_at` is not
  newer than the stored row.
- **On the device:** `pulledRowWins()` writes a pulled row only if the local
  row is missing or strictly older. A tie keeps the local row.

Timestamps are **never compared as strings**. The app writes
`2026-12-22T19:00:00.123Z` and Postgres returns `2026-12-22T19:00:00.123456+00:00`.
`parseTime()` reads both, including the microseconds older Safari rejects.

A word and its two cards are separate rows. Editing a word on one device
while reviewing it on another keeps both changes.

**Clocks.** `updated_at` comes from each device's own clock, so a device whose
clock runs fast wins ties it shouldn't. A pulled row stamped "in the future"
also counts as unsynced until the next push. That is harmless, because the
server ignores it, but it can make the sign-out warning's count briefly too
high. Keeping devices on automatic time avoids both.

## 6. Tombstones

Nothing is ever deleted on the server. The app has no delete grant there.
Deleting a word sets `deleted = true` on it and its cards, and that
tombstone syncs like any edit, so the word disappears on every device. The
one real deletion sync performs is in section 7.

## 7. First sign-in on a device

A device remembers which account its words belong to in
`local_owner_user_id`. Words added while never signed in have no owner.

- **No owner, no words:** pull everything, then set the owner.
- **No owner, has words:** the account's words are downloaded first, *into
  memory only*. Local words whose Turkish (first alternative, through
  `normalise()`) already exists in the account count as duplicates. You're
  asked "Upload N words to your account?", with "M words already in your
  account will be skipped" when there are any.
  - **Upload:** the account's words are fetched again, since time may have
    passed. Duplicates are deleted from the device **for good**, together
    with their cards: they were never on the server, and a tombstone would
    only upload junk. The account's copy, including its progress, is the one
    kept. The owner agreed to this exception to non-negotiable 2. The rest
    of the device is pushed, then the account is pulled, then the owner is set.
  - **Not now:** signs out. Nothing on the device or the server changes.
- **Same owner:** a normal sync.

## 8. A different account

If the owner is a different account, you're asked "This device has words
from another account. Erase them from this device first?". The question
mentions any changes of the other account that were never synced, and
offers "Export a backup first".

- **Erase and continue:** removes words, cards and the sync keys from the
  device, keeping `last_backup_at` and the daily new-card count. Then it pulls
  the new account, which becomes the owner.
- **Cancel:** signs out. Nothing changes.

The other account's words on the server are never touched.

## 9. Signing out

1. If there are unsynced changes and the device is online, a final push is
   tried.
2. If changes still couldn't be pushed (offline, or the push failed), the
   signed-out block says "N changes aren't synced yet. They'll stay on this
   device and sync next time you sign in."
3. The session is cleared on this device only, which works offline. Words
   stay, and so does `local_owner_user_id`. Signing back in with the same
   account pushes what was left behind.

**Erase everything** still clears the device, sync keys included. While
signed in, its panel warns that the words come back from the account on the
next sync unless you sign out first.

## 10. What stays on the device

The `meta` table never syncs:

| Key | Why it's per device |
|---|---|
| `new_introduced_today` | The daily new-card cap counts per device. Studying on two devices on the same day can start up to twice the cap. |
| `last_backup_at` | A CSV backup is a file on this device. |
| `review_streak` | The Progress streak. Studying only on another device doesn't extend it here. |
| `last_intro_day`, `last_progress_intro_day` | Opening motion, once a day per screen. |
| `sync_last_push_at`, `sync_pull_cursor`, `sync_last_success_at`, `local_owner_user_id` | Sync's own bookkeeping. |

The CSV export is still the backup that needs no account (`backup.md`).

## 11. Errors

Sync never throws into the UI and never blocks it. Every failure ends up in
the status line, and the next trigger simply tries again:

| Status | Meaning |
|---|---|
| Synced 2 min ago | The last sync finished. The time refreshes every 30 s. |
| Syncing… | A sync is running. |
| Offline | The browser is offline or the server can't be reached. Changes wait on the device. |
| Couldn't sync: *reason* | The server refused something, for example an expired session. |

Because the push watermark and the pull cursor only move after a complete
success, a failure at any point means the next sync redoes that step. It
never skips one.

## 12. Server side, for reference

Set up outside this repo and not changed from here: `public.words` and
`public.cards` with the same columns as Dexie, plus `user_id` (default
`auth.uid()`) and `synced_at` (set by a trigger on every accepted write).
Row Level Security limits each user to their own rows. Grants are select,
insert and update, with no delete. The card fields `due_at`, `last_reviewed_at`,
`mastered_at` and `introduced_at` are Postgres `date`.
