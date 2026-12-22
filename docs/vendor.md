# Vendored libraries

Loaded at runtime as native ES modules from esm.sh. No npm, no build step.
Every version is pinned exactly, never a range like `@2` or `@4`. A floating
version could change under an installed app without a deploy, and
`sw.js` caches only the exact paths listed in `PINNED_LIBRARY_PATHS`.

| Library | Version | Source | Loaded by |
|---|---|---|---|
| Dexie | 4.4.7 | `https://esm.sh/dexie@4.4.7` | `js/db.js`, static import |
| @supabase/supabase-js | 2.121.0 | `https://esm.sh/@supabase/supabase-js@2.121.0?bundle` | `js/supabase.js`, lazy `import()` |

`?bundle` makes esm.sh serve supabase-js and its sub-packages (auth, postgrest,
realtime, storage, functions) as one file, so going offline needs only two cached
URLs.

## Upgrading

1. Check the release notes for the new version.
2. Change the version in the import URL, in `PINNED_LIBRARY_PATHS` in `sw.js`,
   and in this table.
3. Bump `CACHE_VERSION` in `sw.js`.
