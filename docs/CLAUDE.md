# CLAUDE.md — Turkish vocabulary trainer

Read this before writing any code. It governs everything.

## What this is

A personal Turkish vocabulary trainer using the Leitner spaced-repetition
system. Single user, single device. Runs as an installable PWA. Works fully
offline — there is no server and no account.

Data lives only in the browser's local storage on that one device. Backup and
bulk word entry both go through the same mechanism: exporting and importing a
CSV file by hand. See `backup.md`.

## Stack — do not substitute

- Plain HTML, CSS, JavaScript. **No framework.** No React, no Vue, no Svelte.
- **No build step.** The files served are the files written. No bundler, no
  transpiler, no npm scripts to produce output. ES modules loaded natively.
- **Dexie** for local storage (wrapper over IndexedDB).
- No CSS framework. Hand-written CSS with custom properties.
- No state management library.
- No backend, no database service, no auth provider. There is nothing to sign
  up for and nothing to configure outside this repo.

If a task seems to need a dependency, stop and ask rather than adding one.

## Architecture rule — the one that matters most

**The UI only ever talks to Dexie.**

    UI  ->  Dexie (local, in the browser)

Every read and every write goes straight to Dexie. There is no second system
to reconcile with, so there is no path where a button press waits on a
network response.

This means:
- The app is fully usable offline, always — that is the only mode it has.
- No spinner ever appears between answering a question and seeing the result.
- There is nothing that can go down, rate-limit, or need a service status page.

## Non-negotiables

1. **Service worker cache name must be versioned** (`vocab-v1`, `vocab-v2`...)
   and old caches deleted on activate. Stale caches are the number one cause
   of "my fix didn't deploy".
2. **Never hard-delete a word or card from the UI's delete action.** Set
   `deleted = true` instead. It costs nothing and it means a mis-tap is
   recoverable by direct database inspection rather than gone.
3. **Never generate IDs server-side or by autoincrement.** `crypto.randomUUID()`
   on the device, always. There is only one device, but this also keeps a CSV
   backup safe to re-import without ID collisions.
4. **The app must be installed to the Home Screen.** iOS evicts
   script-writable storage after roughly seven days without a visit for sites
   that are not installed, which would wipe the local database. This is the
   single most important thing standing between the owner and data loss, given
   there is no cloud copy.
5. **Encourage regular backups.** Since there is no sync and no server copy,
   the CSV export in `backup.md` is the only thing standing between "lost
   phone" and "lost vocabulary." The app should make it easy and occasionally
   suggest it, without being naggy about it.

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
      ui/
        today.js         Today tab
        words.js         Words tab, backup/import panel
        stats.js         Progress tab
        sheet.js         the bottom sheet: open, close, swipe
        addsheet.js      Add and Edit word, inside the sheet
        paste.js         paste-a-list pane of the Add sheet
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
- `scheduler.js`, `matcher.js`, `wordstats.js` and `backup.js` are **pure**:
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

## When in doubt

Ask before: adding a dependency, changing the schema, or changing the Leitner
intervals. Everything else, use judgement and note the decision in the commit
message.
