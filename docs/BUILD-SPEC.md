# BUILD-SPEC.md — Turkish vocabulary trainer

## 1. Purpose

The owner is learning Turkish and collects new words and phrases daily. This
app turns that growing list into long-term memory using the Leitner
spaced-repetition system, in short sessions on one device.

**The north-star feature is the scheduling engine.** Anything that makes the
daily session faster to start and harder to skip is worth building. Anything
that does not serve that is not.

## 2. Success criteria

The app succeeds if, three months in, the owner still opens it most days and
the mastered count is climbing. That means:

- A session must be startable in **two taps from the Home Screen icon**.
- A session must be completable in **under three minutes**.
- It must work with no signal, standing on a platform.
- A lost or wiped device must not mean lost vocabulary, as long as the owner
  has downloaded a backup — see `backup.md`.

## 3. Scope

### In scope (v1)

- Add words manually in the app, and in bulk via CSV import — see `backup.md`.
- Daily session drawn from what is actually due, plus a few new words.
- Five Leitner levels with widening intervals, a mastered state, and a single
  recall check six months later.
- **Three exercise types**, chosen by level: meet the word, multiple choice,
  typed answer. See §5.
- Both directions tested and tracked separately (§4).
- Diacritic-insensitive matching with typo tolerance.
- Multiple accepted answers per card.
- Practice mode that does not affect scheduling.
- Edit and delete words.
- Stats: total, mastered, mastered this month, level distribution, 14-day
  forecast.
- CSV export/import for backup and bulk add — see `backup.md`.
- Offline-first, installable.

### Out of scope (v1)

Audio and pronunciation. Images. Example-sentence testing. Grammar drills.
Conjugation. Sharing. Any second user account. Multi-device sync. A backend of
any kind. Import from Anki. Leech detection. Themes. Dark mode. **Streaks, XP,
leagues, lives, or any other engagement mechanic** — see §11.

Write these down and leave them alone. The failure mode for a project like
this is building features instead of reviewing vocabulary.

## 4. Cards, not words

The most important modelling decision in the app.

A **word** is content: `görmek` / `to see`.

A **card** is one direction of testing. Every word has exactly two:

- `tr_to_en` — shown `görmek`, answer `to see`. **Recognition.** Easier.
- `en_to_tr` — shown `to see`, answer `görmek`. **Production.** Much harder,
  and the one that matters for speaking.

Each card carries its own level, due date and history. Hence a separate
`cards` table.

**Recognition gates production.** A word's `en_to_tr` card is not introduced
until its `tr_to_en` card reaches level 2. See `scheduling-engine.md` §7.

## 5. The three exercise types

Difficulty ramps with level. This is the single biggest change from the first
draft of this spec, which required typing at every level — punishing on a word
seen once, and miserable on an iPad.

| Level | Mode | What it asks |
|---|---|---|
| 0 | `introduce` | Nothing. Meet the word |
| 1–2 | `choice` | Pick from four options |
| 3–6 | `type` | Type the answer |

### `introduce` — meet the word

    +-----------------------------+
    |  New word            2 / 14 |
    |                             |
    |          görmek             |
    |          to see             |
    |                             |
    |   "Onu dün gördüm."         |   example, if present
    |                             |
    |  [       Got it           ] |
    +-----------------------------+

No input, no scoring. The card moves to level 1 due tomorrow on tap.

A few cards later the same word returns as a `choice` question. That
reinforcement **does not affect the schedule** — see `scheduling-engine.md` §4.
Show it as a normal choice question; do not label it as a test.

### `choice` — four options

    +-----------------------------+
    |  TR -> EN            5 / 14 |
    |                             |
    |          görmek             |
    |                             |
    |  [  to hear               ] |
    |  [  to see                ] |
    |  [  to walk               ] |
    |  [  to open               ] |
    |                             |
    |   ▢  ▣  ▢  ▢  ▢             |
    +-----------------------------+

Tapping an option answers immediately — no confirm step. Correct turns
turquoise; wrong turns bole and the correct option is simultaneously
highlighted turquoise.

Distractor selection is specified in `scheduling-engine.md` §5. Options are
shuffled every time.

### `type` — the real test

    +-----------------------------+
    |  EN -> TR            7 / 14 |
    |                             |
    |        I am seeing          |
    |                             |
    |  [ your answer            ] |
    |                             |
    |  [        Check           ] |
    |                             |
    |   ▢  ▢  ▣  ▢  ▢             |
    +-----------------------------+

Enter submits. The input is autofocused so the keyboard is already up.

`autocorrect`, `autocapitalize`, `autocomplete` and `spellcheck` are all **off**.
iOS autocorrect will otherwise rewrite Turkish words into English ones.

## 6. Answer feedback

Three results from `matcher.js`, applying to both `choice` and `type`:

**Correct** — brief confirmation, level indicator advances one compartment,
auto-advance after ~800ms. No second tap; it would double the taps in a
session.

**Correct with typo** (`type` only) — accepted, level advances, but the correct
spelling is shown next to what was typed with differing characters
highlighted. Requires a tap, because it needs reading.

**Wrong** — correct answer shown clearly. Level indicator falls back to
compartment 1. Requires a tap.

There is no "I was actually right" override. It is a foot-gun; typo tolerance
already covers the honest cases.

## 7. Screens

Six.

**Today** — home and default route. Count due, count of new words waiting, one
large primary button. Secondary, quieter: practice. If nothing is due, the
finished state (§9).

**Session** — the queue itself, one entry at a time, per §5.

**Words** — full list, searchable, each row showing both direction indicators.
Tap to edit. Prominent add button.

**Add / Edit word** — Turkish, English, optional example, optional tags. The
`|` convention explained inline.

**Stats** — total words, mastered, mastered this month, cards at each level,
14-day due forecast.

**Practice** — same session UI, drawing random non-due cards. Must be visibly
distinct from a real session: a persistent label, and no level indicators,
since nothing is moving. See `scheduling-engine.md` §9.

Navigation is a bottom tab bar on narrow screens — Today, Words, Stats — and a
left rail on wide ones. No hamburger menu.

## 8. Onboarding

There isn't one. First launch opens the add-word screen with a single line of
copy explaining what to do. No tour, no carousel, no account setup wizard.

The interface should be learnable by using it. If a screen needs explaining,
the screen is wrong.

## 9. Empty and finished states

If nothing is due and no new words wait, Today shows a genuine finished state:
what is due tomorrow, an invitation to add words, and practice as a quiet
option.

This screen will be seen constantly in a working system and should read as the
day's work being done, not as a dead end or an error.

## 10. Adding words

**In the app** — for words heard in the street. Turkish and English required,
example and tags optional. Saving creates the word plus both cards and returns
to an empty form, so several can go in at once.

**CSV import** — for a lesson's worth of new words at once, or a full backup
restore. See `backup.md`. Every imported row creates both cards, same as
adding one word at a time — there is no separate path where a word can exist
without its cards and go invisible to the scheduler.

### Alternatives — the `|` convention

Both fields accept multiple accepted answers separated by a pipe:

    en: to see|to watch
    tr: araba|otomobil

Any one is accepted. The **first** is canonical: shown as the prompt, shown as
the correct answer, and used as the `choice` option text.

Without this, `en_to_tr` cards are unusable — half of English words have two
reasonable Turkish translations and being marked wrong for knowing both is
infuriating.

### Duplicates

On save, check for an existing word with the same normalised Turkish string.
Warn but allow — Turkish has genuine homographs, and blocking is worse than a
duplicate.

## 11. No engagement mechanics

No streak counter, no XP, no leagues, no lives, no daily goal ring, no
notification nagging beyond a single optional reminder.

These exist in commercial language apps to serve retention metrics, and the
reported cost is anxiety, pressure, and attention drifting from learning to
maintaining the number. There is one user here and no metric to optimise.

The measure of progress is **words mastered this month**. It reflects the
actual goal, survives a holiday, and cannot be lost by missing a Tuesday.

One optional daily reminder at a chosen time is acceptable in Phase 4, if
web push proves workable on an installed iOS PWA. One. Not a nag.

## 12. Architecture

Three layers, strictly ordered. Each may only call the layer below.

    ui/                            screens, rendering, event handlers
    scheduler.js + matcher.js + backup.js     pure logic, no I/O
    db.js                          Dexie — all local reads and writes

`scheduler.js`, `matcher.js` and `backup.js` take plain objects/strings and
return plain objects/strings. They import nothing from `db.js`, touch no DOM,
and never read the clock — current time is always a parameter. This makes the
trickiest logic in the app the easiest to verify.

There is no fourth layer. Nothing in this app talks to a network.

## 13. Hosting and deployment

Static files on GitHub Pages, Netlify or Cloudflare Pages, or simply opened
locally during development. All free, all serve HTTPS, which the service
worker requires for a real deployment.

A public repo is fine — there is no key or credential in this codebase to
protect, because there is nothing to authenticate against.

**The app must be installed to the Home Screen.** iOS evicts script-writable
storage after roughly seven days without a visit for sites that are not
installed, which would wipe the local database — the only copy of the data
that exists besides a manual CSV backup (`backup.md`). Load-bearing, not
polish.

## 14. Quality floor

- Works with no network, from a cold start, on every screen.
- Keyboard-usable throughout: Enter submits, number keys 1–4 select choice
  options, Tab reaches everything, focus is visibly indicated.
- Respects `prefers-reduced-motion` — the level-up animation needs a static
  fallback.
- Readable at the system's largest accessible text size.
- Touch targets at least 44px. Choice options at least 52px, since they are
  tapped fast and a mis-tap is scored as wrong.
- No layout shift when the iOS keyboard appears. Test on device, not in a
  simulator.
