# CLAUDE.md — Turkish vocabulary trainer

Read this before writing any code. It governs everything.

## What this is

A personal Turkish vocabulary trainer using the Leitner spaced-repetition
system. Single user. Runs as an installable PWA. Works fully offline and
fully signed out. It is **local-first**: each device keeps its own complete
copy in the browser's local storage. Signing in to the **optional** Supabase
backend only adds two-way sync of words and progress across your devices.
Signing out only stops syncing, and never deletes words from the device. See
`docs/sync.md`.

Backup and bulk word entry both go through the same mechanism: exporting and
importing a CSV file by hand. See `backup.md`.

## Stack — do not substitute

- Plain HTML, CSS, JavaScript. **No framework.** No React, no Vue, no Svelte.
- **No build step.** The files served are the files written. No bundler, no
  transpiler, no npm scripts to produce output. ES modules loaded natively.
- **Dexie** for local storage (wrapper over IndexedDB).
- No CSS framework. Hand-written CSS with custom properties.
- No state management library.
- **@supabase/supabase-js** for the optional backend (sign-in and sync).
  The project, its tables and Row Level Security are set up outside this repo
  and are not changed from here.
- Third-party libraries are ES modules from esm.sh, **pinned to an exact
  version**, never a range. They are listed in `docs/vendor.md`.
- No other backend, database service or auth provider.

If a task seems to need a dependency, stop and ask rather than adding one.

## Architecture rule — the one that matters most

**The UI only ever talks to Dexie.**

    UI  ->  Dexie (local, in the browser)

Every read and every write goes straight to Dexie. No path exists where a
button press in Today, Review, Words or Progress waits on a network response.

Sync sits *beside* Dexie, never between the UI and its data:

    UI  ->  Dexie  <-  js/sync.js  ->  js/supabase.js  ->  Supabase
                       (only while signed in; never awaited by the UI)

This means:
- **`js/supabase.js` is the only file that may talk to Supabase.** Nothing
  else imports the library or calls the Supabase URL. `js/sync.js` decides
  what to push and pull; the rules it follows are pure functions in
  `js/syncmerge.js`.
- Sync is fire-and-forget. Its errors go to the status line in the account
  block and are retried at the next trigger. It never blocks or interrupts
  the UI.
- The app is fully usable offline and signed out, always. When Supabase is
  unreachable, or its library can't load, only the account block in the data
  panel is affected. That is why `js/supabase.js` loads the library with a
  lazy `import()`.
- No spinner ever appears between answering a question and seeing the result.
- The service worker never caches `*.supabase.co`. Apart from the pinned
  libraries, it caches nothing cross-origin.

## Non-negotiables

1. **Service worker cache name must be versioned** (`vocab-v1`, `vocab-v2`...)
   and old caches deleted on activate. Stale caches are the number one cause
   of "my fix didn't deploy".
2. **Never hard-delete a word or card from the UI's delete action.** Set
   `deleted = true` instead. It costs nothing and it means a mis-tap is
   recoverable by direct database inspection rather than gone.
3. **Never generate IDs server-side or by autoincrement.** `crypto.randomUUID()`
   on the device, always. That is what lets two devices create words offline
   and sync later without collisions, and keeps a CSV backup safe to re-import.
4. **The app must be installed to the Home Screen.** iOS evicts
   script-writable storage after roughly seven days without a visit for sites
   that are not installed, which would wipe the local database. This is the
   single most important thing standing between the owner and data loss, and
   syncing only protects you while you're signed in.
5. **Encourage regular backups.** Sync is optional, so the CSV export in
   `backup.md` remains the backup that works without an account, and the one
   that survives a mistake that has already synced everywhere. The app should
   make it easy and occasionally suggest it, without being naggy about it.
6. **Never put the Supabase secret key or the database password anywhere in
   the repo**: not in code, config, docs, tests or commit messages. The app
   uses only the project URL and the *publishable* key, which are public by
   design and live in `js/config.js`. Row Level Security on the server decides
   what a signed-in user can see.
7. **Every write to words or cards sets `updated_at` to now** (an ISO string),
   including `saveCard()`. Sync pushes by it and resolves conflicts by it: a
   write that skips it never syncs. **Never compare timestamps as strings**:
   Postgres returns `…+00:00` and the app writes `…Z`. Use `parseTime()` from
   `js/syncmerge.js`. Server-only columns (`user_id`, `synced_at`) are never
   sent and never stored locally. `meta` never syncs.

## File layout

    index.html
    manifest.json
    sw.js
    /css
      tokens.css        design tokens only
      app.css
    /js
      db.js             Dexie schema + local queries
      backup.js          CSV encode/decode for export & bulk import — pure functions
      scheduler.js      Leitner engine — pure functions, no DOM, no db
      matcher.js        answer normalisation + comparison — pure functions
      motion.js         movement between screens, reduced-motion check
      wordstats.js      word-level counts for the tabs — pure functions
      config.js         Supabase URL + publishable key (public by design)
      supabase.js       the ONLY file that talks to Supabase: auth, upsert, fetch
      sync.js           sync engine: triggers, push, pull, accounts and devices
      syncmerge.js      sync rules — pure functions (which row wins, cursor…)
      ui/
        today.js         Today tab
        words.js         Words tab, backup/import panel
        account.js       sign-in, sync status and sync questions, in the data panel
        stats.js         Progress tab
        sheet.js         the bottom sheet: open, close, swipe
        addsheet.js      New word (the "+") and Edit word, inside the sheet
        paste.js         paste-a-list pane of the Class list sheet
        review.js        review and practice
        nav.js, icons.js, pattern.js, format.js   shared helpers
      app.js            router + bootstrap
    /fonts              Outfit and Inter, self-hosted woff2 + licences
    /icons

## Look and type

The design is called **"İznik paper"**. `docs/design-spec.md` governs it and
`docs/redesign/` holds the reference images; where they differ, the spec wins.
Read the spec before changing any screen.

- **Phone first.** The iPhone is the main device. Wider windows adapt from it.
- Colours, radii, spacing and font families come from `css/tokens.css`. No raw
  colours in `app.css`.
- **Outfit** for headings, big numbers and the Turkish prompt word, **Inter**
  for everything else. Weights 400, 500 and 600.
- Fonts are self-hosted in `fonts/` and listed in `APP_SHELL` in `sw.js`. Never
  load a font from the network; the app must work offline. Any new font must
  first be checked for ç ğ ı İ ö ş ü at 50px.
- Motion follows section 10 of the spec and is instant under
  `prefers-reduced-motion`. Layout never moves while answering.

## Code style

- ES modules, named exports.
- `async/await`, never raw `.then()` chains.
- Plain functions over classes. No inheritance.
- `scheduler.js`, `matcher.js`, `wordstats.js`, `backup.js` and `syncmerge.js` are **pure**:
  same input, same output, no I/O, no `Date.now()` inside them — pass the current time in as an
  argument. This is what makes them testable and what makes the logic
  reviewable.
- Comments explain *why*, not *what*. No commented-out code.
- No `console.log` left in committed code except inside a `DEBUG` guard.

## Build order — follow this, do not skip ahead

Each phase must run and be usable before the next begins.

- **Phase 1** — local only. Dexie, add a word, review session, Leitner engine,
  answer matching. No network.
- **Phase 2** — PWA. Manifest, service worker, offline shell, icons.
- **Phase 3** — backup & bulk import. CSV export of the full dataset
  (content + progress), CSV import with duplicate detection and a
  skip/overwrite choice per row. See `backup.md`.
- **Phase 4** — polish. Stats, editing, the level-up moment, empty states.
- **Phase 5** — optional sync. Supabase sign-in, then two-way sync of words
  and cards. See `docs/sync.md`.

## When in doubt

Ask before: adding a dependency, changing the schema, or changing the Leitner
intervals. Everything else, use judgement and note the decision in the commit
message.
