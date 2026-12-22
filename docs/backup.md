# backup.md

A manual CSV export/import, doubling as the bulk-add path for new words.
Signing in adds a cloud copy through sync (`sync.md`), but sync is optional,
so for a device that has never signed in this is still the entire
data-safety story. Even signed in, it's the one copy that survives a mistake
that has already synced to every device. See `CLAUDE.md` non-negotiables 4–5.

## 1. Why CSV, why manual

The failure this protects against is losing the phone, wiping the browser,
or an iOS storage eviction (`CLAUDE.md` non-negotiable 4). Keeping devices in
agreement is sync's job (`sync.md`), not this file's. A file the owner
controls, in a format any spreadsheet app can open, needs no account and is
easy to inspect.

The same file format serves two purposes:

- **Backup / restore** — download everything, including Leitner progress, and
  re-import it after data loss to pick up exactly where you left off.
- **Bulk add** — paste in new words learned in a lesson or from a list, with no
  progress columns, and they start fresh at level 0.

One CSV shape, two use cases, disambiguated by whether the level columns are
present.

## 2. CSV shape

```
tr,en,example,tags,level_tr_to_en,due_tr_to_en,level_en_to_tr,due_en_to_tr
ev,house,Bu benim evim.,"noun, home",3,2026-09-01,2,2026-08-30
kedi|kedicik,cat,,,,,,
```

| Column | Maps to | Notes |
|---|---|---|
| `tr` | `words.tr` | `\|`-separated alternatives, same convention as the app |
| `en` | `words.en` | Same |
| `example` | `words.example` | Optional |
| `tags` | `words.tags` | Optional, comma-separated — quoted in the CSV since it contains commas |
| `level_tr_to_en` | `cards.level` where `direction = 'tr_to_en'` | Blank means "no progress data — start at level 0" |
| `due_tr_to_en` | `cards.due_at` for the same card | Blank while level is 0 |
| `level_en_to_tr` / `due_en_to_tr` | Same, other direction | |

Only the four content columns are required. The four progress columns are
what make a downloaded backup restore progress rather than resetting it —
without them, re-importing your own backup would silently demote every word
back to level 0.

Standard CSV quoting: a field containing a comma, quote, or newline is wrapped
in double quotes, with internal quotes doubled. This is what lets `tags` hold
a comma-separated list inside a comma-separated file.

## 3. Export

Reads every non-deleted word plus its two cards, serialises to the shape
above, and triggers a browser download — `turkish-words-backup-YYYY-MM-DD.csv`.
No network call, no server round trip; the whole thing happens against Dexie
and a `Blob`.

## 4. Import

1. Read the file, parse rows.
2. For each row, look up an existing word by **canonical Turkish key** — the
   same `normalise(firstAlt(tr))` comparison the Add/Edit screen already uses
   for its duplicate warning (`matcher.md` §1).
3. Show a preview before writing anything:
   - No existing match → labelled **New**, added automatically.
   - A match exists → labelled **Duplicate**, defaulting to **Skip**. The
     owner can flip it to **Overwrite** per row.
4. On confirm: new rows create a word plus both cards, applying any
   level/due_at the row carried instead of always starting at level 0.
   Overwritten rows update the word's content and, if the row carries
   progress, its cards' level/due_at.

Duplicate detection matches on the Turkish word only, not English — the same
rule the Add/Edit screen already applies. Two words can legitimately share an
English translation (synonyms); they cannot legitimately share a Turkish
spelling in this dataset.

## 5. What is deliberately not here

No conflict resolution beyond skip/overwrite, no merge of partial progress
between an existing card and an imported one, no scheduled/automatic backups,
no cloud storage of the file. Keeping several devices in agreement belongs
to sync (`sync.md`), which works row by row with `updated_at`. A CSV import
is just a batch of local writes, and those sync like any others when signed
in.
