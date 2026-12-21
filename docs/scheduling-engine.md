# scheduling-engine.md

The north star. Everything else in the app is a delivery mechanism for this.

`scheduler.js` is **pure**: plain objects in, plain objects out. No database
access, no DOM, and no reading the clock — today's date is always passed in as
an argument. That constraint is what makes the hardest logic in the app also
the easiest to test.

## 1. Levels, intervals and modes

```js
export const INTERVALS = {
  1: 1,
  2: 3,
  3: 7,
  4: 16,
  5: 35
};

export const MODES = {
  1: 'choice',   // multiple choice, four options
  2: 'choice',
  3: 'type',
  4: 'type',
  5: 'type',
  6: 'type'      // the six-month recall check
};

export const LEVEL_NEW      = 0;
export const LEVEL_MASTERED = 6;
export const LEVEL_RETIRED  = 7;

export const MASTERED_CHECK_DAYS = 180;
export const MASTERED_FAIL_LEVEL = 3;
```

A card at level *n* answered correctly moves to level *n+1* and becomes due
`INTERVALS[n+1]` days later.

### Two things the levels control

**Timing**, which is the whole point of a Leitner system. Five correct answers
inside one week means the word is in short-term memory. Five spread across two
months means it is actually learned.

**Difficulty**, which is new. Levels 1–2 are answered by picking from four
options; levels 3 and up require typing. Full production typing on a word seen
once is discouraging and teaches little; it belongs later, once the word is
familiar. See §5.

## 2. Why the intervals are what they are

An earlier draft used 1 / 2 / 4 / 8 / 16 days, reaching "mastered" after 31
days. That is too fast to mean anything — the same short-term-memory illusion
the system exists to defeat, dressed up in five steps.

Babbel, the closest reference point for how this app should feel, schedules a
correctly-answered word at one day, then four, seven, fourteen, sixty, and
finally six months. This spec follows the same shape at slightly tighter
spacing: **1 / 3 / 7 / 16 / 35**, then a single check at six months.

First sight to retired: about eight months. That is what learning a word
actually costs.

Shortening the intervals to make progress feel faster stops the app working.
It becomes a quiz.

## 3. The transition function

```js
/**
 * @param card  {level, due_at, correct_count, wrong_count, ...}
 * @param wasCorrect boolean
 * @param today ISO date string 'YYYY-MM-DD'
 * @returns a new card object — never mutates the input
 */
export function applyReview(card, wasCorrect, today) { ... }
```

**Correct, levels 1–4** — level `n + 1`, due `today + INTERVALS[n+1]`.

**Correct, level 5** — level becomes 6 (mastered), due `today + 180`.
This fires the mastered moment (`design-spec.md` §5).

**Correct, level 6** — level becomes 7 (retired), `due_at` null. Never
scheduled again. No celebration; that already happened.

**Wrong, levels 1–5** — level drops two, never below 1, due `today + 1`.
So 5 → 3, 4 → 2, and 3, 2 or 1 → 1. See below.

**Wrong, level 6** — level becomes 3, due `today + 7`. Not level 1: the word
was genuinely learned once and will re-climb quickly. Sending it to the very
start after six months is punishment rather than scheduling.

Level 0 never reaches this function. See §4.

`last_reviewed_at` is set to now. `correct_count` or `wrong_count` increments.

### On dropping two levels

Classic Leitner sends a forgotten card back to level 1. In use that proved too
harsh: a single slip on a word known for weeks erased all of that progress,
and the daily due list filled with words that were mostly known, crowding out
the ones that needed the work.

Dropping two levels still costs something real. A level 5 card lands at 3, so
it is typed again within days instead of in five weeks, and the interval that
let it slip does not repeat straight away. But one mistake no longer counts
as never having learned the word. A word that really is forgotten keeps
failing and reaches level 1 within a couple of reviews anyway.

The rule is one constant, so switching back is one word:

```js
export const FAILURE_MODE = 'demote_two';   // or 'reset', 'demote_one'
```

`reset` sends every wrong card to level 1; `demote_one` drops one level. None
of the modes touches the six-month rule above, which stays separate. Cards
need no migration: a change applies from the next wrong answer on.

## 4. Introducing a new word

A level-0 card is never tested. The first time it appears it is shown as a
**meet the word** card: Turkish, English, example sentence, tap to continue.

Failing a word on first sight teaches nothing and is the fastest way to make a
session feel bad.

On tap the card goes to level 1 due tomorrow, and `introduced_at` is set. This
is `introduce()`, not `applyReview()`:

```js
export function introduce(card, today) { ... }
```

Immediately after an introduction the session shows the same word once as a
multiple-choice question. **This check does not touch the schedule.** Right or
wrong, the card stays at level 1 due tomorrow. It exists purely to force one
retrieval while the word is fresh, and it is a UI concern — `scheduler.js`
never sees the result.

Keeping reinforcement out of the scheduler is what stops the engine acquiring
special cases.

## 5. Exercise modes

```js
export function modeFor(card) {
  if (card.level === 0) return 'introduce';
  return MODES[card.level];
}
```

### `choice` — levels 1 and 2

Four options, one correct. Distractors come from the user's own words, which
keeps them plausible and needs no external data.

```js
export function pickDistractors(card, allWords, n = 3) { ... }
```

Rules, in priority order:

1. Same answer language as the card's direction.
2. **Never** a word whose answer normalises equal to the correct answer.
   Synonyms exist — `araba` and `otomobil` would produce a question with two
   right answers.
3. Prefer words sharing a tag with the target.
4. Prefer similar length, so length is not a giveaway.
5. Fill the rest at random.

**Fallback:** with fewer than four usable words in the database, return
`'type'` instead. On day three with five words, multiple choice is impossible.
This case will happen and must not throw.

### `type` — levels 3 and up

As specified in `matcher.md` §2–3: normalised comparison, diacritic
insensitive, typo tolerance by length.

## 6. Building the session queue

```js
export function buildSession(cards, words, today, meta, opts) { ... }
```

Returns an **array of entries**, not of cards:

```js
{ card, mode, scheduled }   // scheduled: false means don't call applyReview
```

with

```js
const DEFAULTS = {
  reviewTarget:      10,
  maxNewPerDay:      100,
  maxNewPerSession:  10,
  maxEntries:        30
};
```

`maxNewPerDay` is the ceiling for the whole calendar day, tracked in `meta`
exactly as before. `maxNewPerSession` is new: it caps how many of that
allowance a single `buildSession` call can draw at once, so a large daily
allowance is delivered in batches across several sessions rather than dumped
into one — run the session flow again and the next batch is waiting, until
the day's allowance is spent. `maxEntries` sized itself to fit
`reviewTarget + maxNewPerSession + maxNewPerSession` (review, introduce,
reinforcement) so a full batch of each fits in one session without truncating
the reinforcement entries — see the maxEntries note in Step 5.

**Step 1 — due cards.** Filter to `deleted === false`, `level` 1 to 6,
`due_at <= today`. Note `<=`, not `===`: cards missed on holiday must still
appear.

**Step 2 — order.** By `due_at` ascending (most overdue first), then `level`
ascending (weakest first), then shuffled within ties so the same cards do not
always lead.

**Step 3 — take** up to `reviewTarget`. Each becomes one entry with
`scheduled: true`.

**Step 4 — new words, only if there is room.**

```js
if (dueCards.length >= reviewTarget) return entries;  // no new words today
```

This rule matters more than it looks. If a full day's review is already
waiting, adding new words compounds tomorrow's backlog. Catching up beats
growing. It is the most common way people abandon a spaced repetition system,
and one line prevents it.

Otherwise take up to `min(maxNewPerSession, allowance left today)` level-0
cards, subject to §7. The daily allowance itself (`maxNewPerDay`) is counted
across the whole calendar day via `meta` — not per session — so running the
session flow again later the same day picks up the next batch rather than
re-offering the same words or ignoring the cap. Each new word produces
**two** entries:

```js
{ card, mode: 'introduce', scheduled: true  }
{ card, mode: 'choice',    scheduled: false }   // reinforcement
```

**Step 5 — cap** the total at `maxEntries`. Sized to fit one full batch
(`reviewTarget` reviews + `maxNewPerSession` introductions + the same number
of reinforcements) without truncating anything — a smaller `maxEntries`
relative to `maxNewPerSession` would silently drop reinforcement entries off
the end of the combined list before they ever get shuffled in.

**Step 6 — stop.** If the queue is still short, the session is short. **Never
pad with cards that are not due.** A four-card session ending in a genuine
finished state is the system working. Padding is how a spaced repetition app
quietly becomes a random quiz. The urge to keep going is served by practice
mode (§9) instead.

**Step 7 — order the queue.** Introductions first, while attention is highest.
Then shuffle the scheduled reviews. Place each reinforcement entry roughly four
positions after its introduction — far enough to require real retrieval, close
enough to still be reachable.

## 7. The recognition gate

An `en_to_tr` card is only eligible for introduction if its sibling `tr_to_en`
card is at level 2 or higher.

```js
export function canIntroduce(card, siblingCard) {
  if (card.direction === 'tr_to_en') return true;
  return siblingCard && siblingCard.level >= 2;
}
```

Production is three to four times harder than recognition. Introducing both
directions the same day means failing the hard one repeatedly on a word that
is not yet familiar. Let recognition get a head start.

## 8. Counting what is due

```js
export function dueCounts(cards, today, meta) {
  // -> { due, newAvailable, mastered, retired, total }
}
```

`newAvailable` respects the recognition gate, the daily allowance, **and** the
step-4 rule that a full review day blocks new words. A count that promises
twelve and delivers seven is worse than no count.

## 9. Practice mode

A separate entry point, clearly labelled, drawing random cards at levels 1–5
regardless of due date.

**It calls neither `applyReview` nor `introduce`.** Nothing is written except
`correct_count` and `wrong_count`. No due date moves, no level changes.

This exists because the urge to keep going after a four-card session is real,
and the alternative is padding the real session, which corrupts the schedule.
Give the urge somewhere harmless to go.

## 10. No streak

Deliberately absent. Streak counters push an activity toward being done for
the counter rather than for itself, and the reported experience of apps built
around them is anxiety and pressure as often as motivation. There is no
retention metric here to optimise and no business reason to borrow the
mechanic.

The stats screen shows **words mastered this month** instead. It measures the
thing actually wanted, cannot be destroyed by one missed Tuesday, and does not
punish a holiday.

## 11. Timezone

One rule: **use local device dates, not UTC.**

```js
export function todayString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
```

`toISOString()` is wrong here. It converts to UTC, so in Germany a session at
23:30 in summer records as tomorrow. Reviews happen in the evening; this would
fire constantly.

Days roll at local midnight. If the app is left open across midnight, the due
list recalculates on `visibilitychange`, not on a timer.

## 12. Tests

`scheduler.js` is pure, so these are cheap. Assert:

- Level 3 correct on 2026-01-01 gives level 4 due 2026-01-17.
- Level 5 correct gives level 6 due 180 days out.
- Level 6 correct gives level 7 with null `due_at`.
- Level 6 wrong gives level 3 due 7 days out, **not** level 1.
- Wrong at levels 5, 4, 3, 2, 1 gives 3, 2, 1, 1, 1, due tomorrow, and
  `wrong_count` goes up by one.
- A card due three days ago appears in today's session.
- A card due tomorrow does not.
- **With 10 or more cards due, zero new words are introduced.**
- With 2 due, new words appear, capped at `maxNewPerDay` across sessions.
- A single session never introduces more than `maxNewPerSession`, even with
  a much larger daily allowance left.
- A session is capped by whatever remains of the daily allowance, even when
  that's smaller than `maxNewPerSession`.
- Running several sessions in one day works through the full daily
  allowance in `maxNewPerSession`-sized batches.
- Each new word produces exactly two entries, one scheduled, one not.
- An `en_to_tr` card whose sibling is level 1 is never introduced.
- `modeFor` returns `choice` at level 2 and `type` at level 3.
- `pickDistractors` never returns a synonym of the correct answer.
- `pickDistractors` falls back to `type` with fewer than four words available.
- Nothing mutates its input.

## 13. Deliberately excluded from v1

Leech detection, per-card ease factors, SM-2 / FSRS scheduling, custom
intervals per word, audio, review-ahead, leaderboards, XP.

SM-2 is measurably better at scheduling than Leitner. It is also opaque and
hard to reason about when something looks wrong. For a first spaced-repetition
build, a system whose entire logic fits in one readable file is worth more
than an optimal one. Revisit after a few months of real data.
