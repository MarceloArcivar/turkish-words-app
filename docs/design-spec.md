# design-spec.md

## 1. Direction

Calm, precise, quiet. This is a tool opened for two minutes a day, often
standing up, one-handed, sometimes tired. It should feel like a well-made
physical object, not a product with a growth team.

Light mode only. Same reasoning as the gym app: one mode done properly beats
two done adequately, and this is used in daylight and on a lit screen.

The visual world it borrows from is **İznik ceramics** — the cobalt, turquoise
and white of Ottoman tilework. It gives the app a palette that belongs to the
subject rather than to a template, and it reads as clearly distinct from the
gym app's forest green when both icons sit on the same Home Screen.

## 2. Tokens

```css
:root {
  --paper:      #F7F6F3;   /* app background — cool off-white, not cream */
  --surface:    #FFFFFF;   /* cards, inputs */
  --line:       #E3E1DB;
  --line-firm:  #C9C6BE;

  --ink:        #1C2229;   /* primary text */
  --ink-soft:   #5C6670;   /* secondary */
  --ink-faint:  #8D949B;   /* hints, disabled */

  --cobalt:     #1B4F9C;   /* accent, primary actions, active state */
  --cobalt-dim: #E8EEF7;   /* accent surface */
  --turquoise:  #2E9B96;   /* correct, mastered */
  --turq-dim:   #E4F1F0;
  --bole:       #A93B2E;   /* wrong */
  --bole-dim:   #F7E9E7;

  --r-sm: 6px;
  --r-md: 10px;
  --r-lg: 16px;

  --s-1: 4px;  --s-2: 8px;   --s-3: 12px;  --s-4: 16px;
  --s-5: 24px; --s-6: 32px;  --s-7: 48px;  --s-8: 64px;
}
```

Spacing is a strict 4px scale. Nothing gets an arbitrary value. In a minimal
design, spacing inconsistency is what makes it read as sloppy — there is no
decoration to hide behind.

## 3. Typography

**IBM Plex Sans** for everything, **IBM Plex Mono** for the answer diff.

The choice is functional rather than fashionable. Turkish needs ç, ğ, ı, İ, ö,
ş and ü to render correctly at large sizes — a display face with thin Latin
Extended coverage will produce a broken or mismatched ğ, which in a language
learning app is not a cosmetic problem. Plex has genuinely good coverage of
these and enough character to avoid feeling like a system default.

| Role | Size | Weight | Notes |
|---|---|---|---|
| Prompt word | 40px | 500 | The hero. Tracking `-0.02em` |
| Screen title | 24px | 500 | |
| Body / list | 16px | 400 | |
| Input text | 20px | 400 | Large enough to proofread diacritics |
| Label / meta | 13px | 500 | Sentence case, never uppercase |
| Diff display | 20px | 400 | **Plex Mono** |

Sentence case everywhere. No uppercase labels, no title case.

Two weights only: 400 and 500. Heavier weights make a quiet interface look
loud.

## 4. Signature element — the Leitner box

The one memorable thing in the app, and the reason to keep everything else
plain.

A Leitner system is physically a box with five compartments. Cards move
forward through it as they are learned and fall back to the front when
forgotten. The app makes that literal: five slots, always visible beneath the
card during review.

```
   ▢    ▢    ▣    ▢    ▢
   1    2    3    4    5
```

- Five slots, 28px wide, 4px gap, hairline `--line-firm` border, `--r-sm`.
- The occupied slot is filled `--cobalt`, the rest are empty.
- On a correct answer the fill **slides** to the next slot, 220ms, ease-out.
- On a wrong answer it slides back to slot 1, 320ms — slower, so the fall is
  felt rather than merely observed.
- Slot 5 filled means one more correct answer masters the word.

This is the whole progress system made visible in a single glance, and it
replaces any need for percentages, progress bars, XP, or level numbers
anywhere in the app.

Slots 1–2 are answered by multiple choice and slots 3–5 by typing
(`BUILD-SPEC.md` §5). **Do not mark the difficulty change on the box.** The
ramp should be felt, not announced; a visible boundary at slot 3 turns a
gentle progression into a wall to dread.

The six-month recall check reuses the box with all five slots filled and a
hairline outline around the group. It is not a sixth slot. Nothing about it
should feel like a demotion, because it isn't one.

Under `prefers-reduced-motion`, the fill moves without transition.

## 5. The mastered moment

When a card leaves slot 5, the app takes over the full screen. Same intent as
the gym app's level-up: this is the payoff the whole system exists to deliver,
and it should stop the session for a beat.

The fill leaves slot five and the screen resolves to the word itself, large,
with its translation beneath and a single line: *mastered*. Ground is
`--turq-dim`, mark is `--turquoise`. Tap to continue.

Roughly 2.5 seconds of held state. No confetti, no sound. Spend the boldness
on scale and stillness rather than particles — it fits the rest of the app and
it will not become annoying by the fiftieth time.

Static fallback under reduced motion.

## 6. Review screen layout

Vertically centred, generously spaced, everything above the keyboard fold on a
small iPhone. Nothing else on screen: no navigation, no counters beyond the
`3 / 10`, no distractions.

The direction badge is the one piece of chrome that earns its place —
recognition and production feel different to answer, and knowing which is
being asked before reading the prompt matters.

- `tr_to_en` badge: `--cobalt-dim` ground, `--cobalt` text.
- `en_to_tr` badge: `--turq-dim` ground, `--turquoise` text.

Result states change the surrounding ground, not the layout: `--turq-dim` for
correct, `--bole-dim` for wrong, `--paper` for typo with the correct spelling
shown in mono beneath. **Nothing may shift position between question and
answer** — the layout must be identical, only colour and added text change.
Movement here makes the app feel unsteady at exactly the moment attention is
highest.

## 6a. Meet the word

The calmest screen in the app. No input, no scoring, nothing at stake.

Turkish large in `--ink`, English beneath in `--ink-soft` at 20px, example
sentence below that at 15px in `--ink-faint`. A single quiet button: *Got it*.

The badge reads *New word* on `--cobalt-dim`. No Leitner box — there is no
progress to show yet, and showing an empty one implies failure.

## 6b. Multiple choice

Four options stacked, full width, at least 52px tall, `--surface` on
`--line-firm` hairline, `--r-md`. Generous 12px gaps: these are tapped fast on
a moving train and a mis-tap is scored as wrong.

Tapping answers immediately — no confirm step.

- Chosen and correct: `--turq-dim` ground, `--turquoise` border.
- Chosen and wrong: `--bole-dim` ground, `--bole` border, **and** the correct
  option simultaneously takes the turquoise treatment. Seeing the right answer
  next to the mistake is where the learning happens.
- Unchosen options fade to 45% opacity rather than moving or collapsing.

Options never reorder or resize on answer. Same rule as everywhere else in the
session: colour changes, layout does not.

## 6c. Practice mode

Must be unmistakable at a glance, or it will be mistaken for a real session
and its lack of consequence will feel like a bug.

- A persistent pill at the top: *Practice — nothing is scored*.
- **No Leitner box.** Nothing is moving; showing a static one is a lie.
- Ground stays `--paper` on correct answers rather than turning turquoise.
  Muted feedback, because nothing was won.

On Today it is a text link beneath the primary button, not a second button.
It is a release valve, not a feature.

## 7. Words screen

A plain list. Turkish canonical form in `--ink`, English in `--ink-soft`
beneath it, and two small level indicators on the right — a compact version of
the Leitner box showing both directions.

Mastered words show a turquoise mark rather than a slot row.

Search filters as you type, matching both fields and ignoring diacritics —
using the same `normalise()` as the matcher, so searching `gormek` finds
`görmek`.

## 8. Copy

Plain, active, specific. The interface never apologises and never celebrates
in the abstract.

| Instead of | Write |
|---|---|
| Submit | Check |
| Congratulations! | Mastered |
| No items to display | Nothing due today. 6 words due tomorrow. |
| Keep your streak alive! | *(nothing — there is no streak)* |
| 7 day streak | 9 words mastered in August |
| Incorrect | Followed directly by the correct answer, no label |
| Are you sure? | Delete görmek? |

The empty state is the one to get right, because it is the most frequent
screen in a working spaced-repetition app. It should read as the day's work
being finished, not as an absence of content.

## 9. Icon

Home Screen icon should be legible at 60px and unmistakable next to the gym
app. Cobalt ground, a single white glyph. The Leitner box motif — five marks,
one filled — works at that size and means something. Avoid flags, avoid the
letter T.
