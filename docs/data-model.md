# data-model.md

Two tables stored in the browser via Dexie/IndexedDB, plus a local-only
`meta` table. While signed in, `words` and `cards` sync to identical tables
in Supabase. See `sync.md`, and `backup.md` for the backup that needs no account.

## 1. Field conventions

| Field | Type | Notes |
|---|---|---|
| `id` | uuid string | `crypto.randomUUID()`, generated **on the device** |
| `updated_at` | ISO 8601 string | Set to now on **every** write, `saveCard()` included. Sync pushes and resolves conflicts by it. Compare with `parseTime()`, never as strings |
| `deleted` | boolean | Tombstone. See `CLAUDE.md` non-negotiable 2 |

Never use the Turkish word as a key, and never use an autoincrementing
integer — an imported CSV can carry rows whose IDs must not collide with
what is already in the database.

## 2. `words`

Content only. No scheduling state lives here.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `tr` | text | Turkish. `\|`-separated alternatives, first is canonical |
| `en` | text | English. Same convention |
| `example` | text | Optional example sentence |
| `tags` | text | Optional, comma-separated. Free-form |
| `created_at` | timestamp | |
| `updated_at` | timestamp | |
| `deleted` | boolean | |

## 3. `cards`

Scheduling state. Two rows per word — see `BUILD-SPEC.md` §4.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `word_id` | uuid | FK to `words.id` |
| `direction` | text | `tr_to_en` or `en_to_tr` |
| `level` | integer | 0 = new, 1–5 = active, 6 = mastered, 7 = retired |
| `mastered_at` | timestamp | When it first reached level 6. Drives "mastered this month" |
| `due_at` | date string | `YYYY-MM-DD`. Null while level 0 |
| `last_reviewed_at` | timestamp | Null until first review |
| `correct_count` | integer | Lifetime, for stats |
| `wrong_count` | integer | Lifetime, for stats |
| `introduced_at` | timestamp | When it left level 0. Null while new |
| `updated_at` | timestamp | |
| `deleted` | boolean | |

`due_at` is a **date**, not a timestamp. Reviews are a daily activity; a card
due "today" should be due all day regardless of what hour it was answered
yesterday. Storing a timestamp here creates the annoying case where a card is
not due until 21:47 because that is when it was last answered.

Unique constraint on `(word_id, direction)`, enforced in application code —
`addWord` always creates exactly one of each.

## 4. Local-only tables

**`meta`** — key/value strings.

| Key | Purpose |
|---|---|
| `new_introduced_today` | `YYYY-MM-DD:count`, caps daily new cards. Per device |
| `last_backup_at` | When a CSV was last exported from this device |
| `review_streak` | `YYYY-MM-DD:count`, the last day studied and the run of days. Per device |
| `last_intro_day`, `last_progress_intro_day` | The day Today / Progress last played their opening motion |
| `local_owner_user_id` | The account this device's words belong to. Absent until the first sign-in |
| `sync_last_push_at` | When the last fully successful push started |
| `sync_pull_cursor` | Newest server `synced_at` pulled, as the server wrote it |
| `sync_last_success_at` | For "Synced 2 min ago" |

`meta` never syncs. Sync's keys are explained in `sync.md` §10.

No streak key. Streaks are deliberately absent from this app —
`scheduling-engine.md` §10 and `BUILD-SPEC.md` §11.

"Mastered this month" is derived from `cards.mastered_at` at read time.

## 5. Dexie schema

```js
db.version(1).stores({
  words: 'id, updated_at, deleted',
  cards: 'id, word_id, direction, level, due_at, updated_at, deleted, [level+due_at]',
  meta:  'key'
});
```

The compound index `[level+due_at]` is what makes the session query fast once
there are a few thousand cards. Add it now; retrofitting an index means a
schema version bump.

Dexie handles version migrations, so adding a field later is a `version(2)`
block, not a data loss event.

## 6. Where the data actually lives

On each device, in IndexedDB. While signed in, `words` and `cards` also live
in Supabase (`public.words`, `public.cards`). The server adds two columns
the app never sends or stores: `user_id` and `synced_at`. The server never
deletes rows. Tombstones sync like any other change. Card date fields are
Postgres `date`, matching the `YYYY-MM-DD` strings above.

Signed out, or never signed in, the device's IndexedDB is the only copy, and
a CSV export (`backup.md`) is the only safety net. That is why
non-negotiables 4 and 5 in `CLAUDE.md` still matter.
