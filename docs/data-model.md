# data-model.md

Two tables, mirrored between Dexie and Supabase. Same field names on both
sides so sync stays a dumb copy rather than a translation.

## 1. Field conventions

Every synced row carries these four:

| Field | Type | Notes |
|---|---|---|
| `id` | uuid string | `crypto.randomUUID()`, generated **on the device** |
| `updated_at` | ISO 8601 string | Set by the **server**, never by the device |
| `deleted` | boolean | Tombstone. Rows are never physically removed |
| `dirty` | 0 or 1 | **Local only.** Never sent to Supabase |

`dirty` marks a row as changed since the last successful push. It exists only
in Dexie and is indexed, because the sync engine queries it on every run.

Never use the Turkish word as a key. Never use an autoincrementing integer.
Two devices offline will both create id 47 and one of them will lose data.

## 2. `words`

Content only. No scheduling state lives here.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `user_id` | uuid | Supabase only; `auth.uid()` |
| `tr` | text | Turkish. `\|`-separated alternatives, first is canonical |
| `en` | text | English. Same convention |
| `example` | text | Optional example sentence |
| `tags` | text | Optional, comma-separated. Free-form |
| `created_at` | timestamp | |
| `updated_at` | timestamp | |
| `deleted` | boolean | |

## 3. `cards`

Scheduling state. Two rows per word — see `BUILD-SPEC.md` §5.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `user_id` | uuid | Supabase only |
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

Unique constraint on `(word_id, direction)`.

## 4. Local-only tables

Not synced, Dexie only.

**`meta`** — key/value strings.

| Key | Purpose |
|---|---|
| `last_synced_at` | ISO timestamp, the sync watermark |
| `new_introduced_today` | `YYYY-MM-DD:count`, caps daily new cards |

No streak key. Streaks are deliberately absent from this app —
`scheduling-engine.md` §10 and `BUILD-SPEC.md` §11.

`new_introduced_today` is local rather than synced on purpose. Introducing four
new words on the iPhone and four more on the iPad in one day is a mild
over-run, not a problem, and syncing a counter that changes several times per
session would create conflicts for no real benefit.

"Mastered this month" is derived from `cards.mastered_at`, which does sync, so
the number is the same on every device.

## 5. Dexie schema

```js
db.version(1).stores({
  words: 'id, updated_at, dirty, deleted',
  cards: 'id, word_id, direction, level, due_at, updated_at, dirty, deleted, [level+due_at]',
  meta:  'key'
});
```

The compound index `[level+due_at]` is what makes the session query fast once
there are a few thousand cards. Add it now; retrofitting an index means a
schema version bump.

Dexie handles version migrations, so adding a field later is a `version(2)`
block, not a data loss event.

## 6. Supabase schema

```sql
create table words (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) default auth.uid(),
  tr          text not null,
  en          text not null,
  example     text,
  tags        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false
);

create table cards (
  id                uuid primary key,
  user_id           uuid not null references auth.users(id) default auth.uid(),
  word_id           uuid not null references words(id) on delete cascade,
  direction         text not null check (direction in ('tr_to_en','en_to_tr')),
  level             integer not null default 0 check (level between 0 and 7),
  due_at            date,
  last_reviewed_at  timestamptz,
  mastered_at       timestamptz,
  correct_count     integer not null default 0,
  wrong_count       integer not null default 0,
  introduced_at     timestamptz,
  updated_at        timestamptz not null default now(),
  deleted           boolean not null default false,
  unique (word_id, direction)
);

create index on words (user_id, updated_at);
create index on cards (user_id, updated_at);
```

## 7. The `updated_at` trigger

Device clocks disagree. An iPad forty seconds fast is enough to make
last-write-wins pick the wrong side. The server owns this field.

```sql
create or replace function touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger words_touch before insert or update on words
  for each row execute function touch_updated_at();

create trigger cards_touch before insert or update on cards
  for each row execute function touch_updated_at();
```

Devices may send whatever `updated_at` they like; it is overwritten. The value
the server returns is the authoritative one and is what gets written back
locally.

## 8. Auto-creating cards

Words added through the Supabase table editor have no cards, so the scheduler
cannot see them. This trigger fixes that.

```sql
create or replace function create_cards_for_word()
returns trigger language plpgsql as $$
begin
  insert into cards (id, user_id, word_id, direction)
  values
    (gen_random_uuid(), new.user_id, new.id, 'tr_to_en'),
    (gen_random_uuid(), new.user_id, new.id, 'en_to_tr')
  on conflict (word_id, direction) do nothing;
  return new;
end $$;

create trigger words_create_cards after insert on words
  for each row execute function create_cards_for_word();
```

`on conflict do nothing` matters: the app also creates cards locally when a
word is added in-app, and those get pushed. Without it, a race produces a
constraint violation and a failed sync.

## 9. Row Level Security

**RLS is off by default on new tables and everything works perfectly without
it.** That is the trap. The app functions, data saves, nothing looks wrong —
and the entire vocabulary list is readable by anyone with the URL.

```sql
alter table words enable row level security;
alter table cards enable row level security;

create policy "own words" on words
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own cards" on cards
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```

`using` governs reads, `with check` governs writes. Both are needed — `using`
alone would let someone insert rows attributed to another user.

### Verify it

Do not assume. In a private browser window, with the anon key and no session:

```js
const { data, error } = await supabase.from('words').select('*');
// Must be: data = [], error = null.
```

An empty array is correct. Rows means RLS is not on. Do this **before** the
first real word goes in.

Also: in the Supabase dashboard, under Authentication → Providers, disable
email signups once the owner's account exists.
