# data-model.md

Two tables, local only, stored in the browser via Dexie/IndexedDB. There is no
server copy — see `backup.md` for how data survives a lost or reset device.

## 1. Field conventions

| Field | Type | Notes |
|---|---|---|
| `id` | uuid string | `crypto.randomUUID()`, generated **on the device** |
| `updated_at` | ISO 8601 string | Set locally whenever the row changes |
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
| `new_introduced_today` | `YYYY-MM-DD:count`, caps daily new cards |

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

There is no server table. The only copy of this data outside the one device's
IndexedDB is whatever CSV file the owner has manually downloaded — see
`backup.md`. Non-negotiable 4 in `CLAUDE.md` (install to the Home Screen) and
non-negotiable 5 (encourage backups) exist specifically because there is no
safety net beyond that.
