# KICKOFF.md

## Before opening Claude Code

Two things, in this order.

**1. Check the API key.** In a terminal:

```bash
echo $ANTHROPIC_API_KEY
```

If that prints anything, unset it before starting. Otherwise Claude Code routes
to pay-as-you-go billing instead of the subscription.

**2. Set up the repo.**

```bash
mkdir turkish-trainer && cd turkish-trainer
git init
mkdir -p docs css js/ui icons
# copy the six spec files into docs/, then:
cp docs/CLAUDE.md ./CLAUDE.md
git add -A && git commit -m "Specs"
```

`CLAUDE.md` lives at the repo root, where Claude Code reads it automatically at
the start of every session. The rest stay in `docs/`.

Supabase setup is **not** needed yet. Phase 1 is local only. Doing it now means
carrying credentials around for a week before anything uses them.

---

## Phase 1 prompt — paste this

> I'm building a personal Turkish vocabulary trainer as an offline-first PWA.
> The full specs are in `docs/`. Read all of them before writing any code:
> `BUILD-SPEC.md`, `data-model.md`, `scheduling-engine.md`, `sync-engine.md`,
> and `design-spec.md`. `CLAUDE.md` at the root governs everything.
>
> I'm building this in four phases and I want to stop at the end of each one.
> **This session is Phase 1 only: local-only, no auth, no Supabase, no network,
> no service worker.** One device, data in Dexie. If you find yourself writing
> anything that touches the network, you've gone too far.
>
> Phase 1 scope:
> - Dexie schema exactly as specified in `data-model.md` §5, including the
>   `dirty` and `updated_at` fields even though nothing reads them yet.
> - `scheduler.js` — the Leitner engine from `scheduling-engine.md`. Pure
>   functions, no I/O, current date passed in as an argument.
> - `matcher.js` — answer normalisation and comparison from `sync-engine.md`
>   §8–10. Also pure. The dotless-i case in §8 is the one that will bite; get
>   it right.
> - All three exercise types from `BUILD-SPEC.md` §5 — meet the word, multiple
>   choice, typed answer — selected by level. The distractor rules in
>   `scheduling-engine.md` §5 matter; a multiple choice question with two
>   correct answers is worse than no question.
> - Today, Session, Words, and Add/Edit screens per `BUILD-SPEC.md` §7.
> - Design tokens and typography from `design-spec.md`, including the
>   five-slot Leitner box indicator, which is the signature element.
> - Tests for `scheduler.js` and `matcher.js` covering the cases listed in
>   `scheduling-engine.md` §8 and `sync-engine.md` §11. Plain JS, run in the
>   browser or with `node --test`. No test framework dependency.
>
> Not in Phase 1: Supabase, auth, sync, service worker, manifest, stats screen,
> practice mode, the mastered celebration.
>
> There is no streak, no XP, and no daily goal in this app — see
> `BUILD-SPEC.md` §11. If you find yourself adding one, don't.
>
> Build in this order, and let me run it after each step:
> 1. `db.js` and the Dexie schema.
> 2. `scheduler.js` plus its tests. Show me the tests passing before any UI.
> 3. `matcher.js` plus its tests. Same.
> 4. Add/Edit word screen, so I can get real data in.
> 5. Today screen with due counts.
> 6. Review session.
>
> Start with step 1 and stop. Don't run ahead.

---

## Between phases

Use the app for a few days before moving on. Phase 1 is genuinely usable on one
device, and a week of real reviewing will surface things no spec can: whether
ten cards is the right session size, whether the typo tolerance is too strict,
whether the recognition gate is too slow.

Adjust the constants before building sync on top. They are all in one place for
exactly this reason.

---

## Phase 2 prompt

> Phase 2: make this an installable PWA. `manifest.json`, service worker with a
> versioned cache name and old-cache cleanup on activate, app-shell caching,
> icons. Follow `BUILD-SPEC.md` §10 and `CLAUDE.md` non-negotiable 3.
>
> No Supabase yet. When it's done, tell me exactly how to install it to the
> Home Screen on iOS and how to force an update after I deploy a change.

---

## Phase 3 prompt

> Phase 3: auth and sync, per `sync-engine.md` §1–7.
>
> Before writing app code, give me the exact SQL to run in the Supabase editor
> — tables, triggers, and RLS policies from `data-model.md` §6–9 — plus the
> verification snippet from §9 so I can confirm RLS is actually on before any
> real data goes in.
>
> Then: magic-link auth, then the sync engine. Push before pull, words before
> cards. The UI must never await a network call.
>
> The iOS redirect case in §2 is the likely failure point — tell me how to test
> it properly on a real device.

---

## Phase 4 prompt

> Phase 4: stats screen per `BUILD-SPEC.md` §7, practice mode per
> `scheduling-engine.md` §9 and `design-spec.md` §6c, the mastered celebration
> per `design-spec.md` §5, empty states, and the quality floor in
> `BUILD-SPEC.md` §14 — reduced motion, keyboard access, focus states, large
> text, no layout shift when the iOS keyboard appears.
>
> Practice mode must write no scheduling state at all. Verify it: run a
> practice session, then confirm every card's `level` and `due_at` are
> unchanged.
>
> Optionally, a single daily reminder via web push, if it works on an installed
> iOS PWA. One reminder at a time I choose. Not a nag, and not a streak.

---

## If it goes sideways

**Claude Code drifting past the phase boundary** — the most likely failure.
Stop it, and re-state the boundary explicitly. Phase discipline is what keeps
this finishable.

**A dependency appears** — `CLAUDE.md` forbids it. Ask why, and push back
unless the reason is genuinely good.

**The service worker serves stale files** — bump the cache version. It will
happen at least once regardless of how carefully it is built.

**Sync produces duplicates** — almost always device-generated IDs being
bypassed somewhere, or `on conflict do nothing` missing from the card trigger.

**Turkish characters compare wrongly** — `matcher.js` §8, and specifically
whether the explicit map runs after the locale lowercase, not before.
