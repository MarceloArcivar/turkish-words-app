# CLAUDE.md — Turkish vocabulary trainer

Read this before writing any code. It governs everything.

## What this is

A personal Turkish vocabulary trainer using the Leitner spaced-repetition
system. Single user (the owner). Runs as an installable PWA on iPhone, iPad
and Mac from one codebase. Works offline. Syncs across devices via Supabase.

## Stack — do not substitute

- Plain HTML, CSS, JavaScript. **No framework.** No React, no Vue, no Svelte.
- **No build step.** The files served are the files written. No bundler, no
  transpiler, no npm scripts to produce output. ES modules loaded natively.
- **Dexie** for local storage (wrapper over IndexedDB).
- **Supabase JS client** for auth and sync, loaded from CDN as an ES module.
- No CSS framework. Hand-written CSS with custom properties.
- No state management library.

If a task seems to need a dependency, stop and ask rather than adding one.

## Architecture rule — the one that matters most

**The UI never talks to Supabase. Ever.**

    UI  ->  Dexie (local)  ->  sync engine  ->  Supabase

Every read and every write goes to Dexie, synchronously from the user's point
of view. The sync engine runs separately and reconciles in the background.

This means:
- The app is fully usable offline, including adding words and reviewing.
- No spinner ever appears between answering a question and seeing the result.
- A failed network call can never lose a review or block the UI.

Any code path where a button press awaits a Supabase response is a bug.

## Non-negotiables

1. **Row Level Security must be on** for every Supabase table before any real
   data is written. Policy: `user_id = auth.uid()`. Verify by querying with an
   anonymous client and confirming zero rows.
2. **Auth is magic-link only.** No password fields anywhere. Email signups are
   disabled in the Supabase dashboard after the owner's account exists.
3. **Service worker cache name must be versioned** (`vocab-v1`, `vocab-v2`...)
   and old caches deleted on activate. Stale caches are the number one cause
   of "my fix didn't deploy".
4. **The Supabase anon key belongs in the source.** It is designed to be
   public. Do not build key-hiding schemes; they are theatre. Security comes
   from RLS.
5. **Never delete rows.** Set `deleted = true`. See `sync-engine.md`.
6. **Never generate IDs server-side or by autoincrement.** `crypto.randomUUID()`
   on the device, always.

## File layout

    index.html
    manifest.json
    sw.js
    /css
      tokens.css        design tokens only
      app.css
    /js
      db.js             Dexie schema + local queries
      sync.js           sync engine
      auth.js           magic link flow
      scheduler.js      Leitner engine — pure functions, no DOM, no db
      matcher.js        answer normalisation + comparison — pure functions
      ui/
        review.js
        words.js
        stats.js
      app.js            router + bootstrap
    /icons

## Code style

- ES modules, named exports.
- `async/await`, never raw `.then()` chains.
- Plain functions over classes. No inheritance.
- `scheduler.js` and `matcher.js` are **pure**: same input, same output, no
  I/O, no `Date.now()` inside them — pass the current time in as an argument.
  This is what makes them testable and what makes the logic reviewable.
- Comments explain *why*, not *what*. No commented-out code.
- No `console.log` left in committed code except inside a `DEBUG` guard.

## Build order — follow this, do not skip ahead

Each phase must run and be usable before the next begins.

- **Phase 1** — local only. Dexie, add a word, review session, Leitner engine,
  answer matching. No auth, no Supabase, no network. Data lives on one device.
- **Phase 2** — PWA. Manifest, service worker, offline shell, icons.
- **Phase 3** — auth and sync. Supabase, magic link, RLS, the sync engine.
- **Phase 4** — polish. Stats, editing, the level-up moment, empty states.

The schema in `data-model.md` already includes every field sync needs
(`id`, `updated_at`, `deleted`, `dirty`). Use it from Phase 1 even though
nothing reads those fields yet. This is deliberate — it avoids a migration
later.

## When in doubt

Ask before: adding a dependency, changing the schema, changing the Leitner
intervals, or making the UI await a network call. Everything else, use
judgement and note the decision in the commit message.
