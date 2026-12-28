# design-spec.md

## 1. Direction

**İznik paper.** Calm, precise, quiet. This is a tool opened for two minutes a
day, often standing up, one-handed, sometimes tired. It should feel like a
well-made physical object, not a product with a growth team.

The visual world is **İznik ceramics**: the cobalt, turquoise and white of
Ottoman tilework. Most of every screen is plain paper with ink on it. Cobalt
arrives in large, confident areas (the Today header, the band on the review
card) and carries a fine star-tile pattern in `--cobalt-line`. The pattern
appears only on cobalt, never on paper.

**Phone first.** The iPhone is the main device; design at 390px wide, then let
wider windows adapt. Main actions sit within thumb reach at the bottom.

Light mode only. One mode done properly beats two done adequately, and this is
used in daylight and on a lit screen.

### Reference images

In `docs/redesign/`. They show intent; where an image and this document
differ, **this document wins**. `docs/mockups.html` shows the previous design
and is superseded.

| Image | Shows |
|---|---|
| `today.png` | Cobalt header with the count and Start review, the box as six tiles, a short list, tab bar |
| `review.png` | A correct multiple-choice answer: card with cobalt band, options, Next |
| `words.png` | Title, search, filter chips, words grouped by class |
| `progress-v2.png` | This week's reviews, your words in one bar, classes. Replaces `progress.png`, which shows the old tab |
| `add-sheet.png` | The Class list sheet with a pasted list (its *Paste a list / One word* switch is gone; see 7a) |

Known difference: the mastered tile in `today.png` puts white text on
`--turquoise`, so use `--turq-deep`.

## 2. Tokens

`css/tokens.css` is the source. Screens use tokens, never raw values.

```css
:root {
  /* Colour */
  --paper:          #FAFAF8;   /* app background */
  --surface:        #FFFFFF;   /* cards, inputs, answer buttons */
  --line:           #E4E2DC;   /* hairlines */
  --line-soft:      #ECEAE4;   /* list separators */
  --line-firm:      #C9C6BE;   /* empty Leitner slots */

  --ink:            #18202A;   /* text */
  --ink-soft:       #5A6573;   /* secondary text */

  --cobalt:         #1B4F9C;   /* primary, header band, active tab, box 1 */
  --cobalt-2:       #3C6DB5;   /* box 2 */
  --cobalt-3:       #A9C0E4;   /* box 3 */
  --cobalt-4:       #D3E0F2;   /* box 4 */
  --cobalt-5:       #E9EFF8;   /* box 5 */
  --bar-3:          #6F93CC;   /* Progress bars for boxes 3-5: stronger than the */
  --bar-4:          #97B2DC;   /* tiles, which would vanish on a grey track */
  --bar-5:          #B9CCE8;
  --cobalt-dim:     #E8EEF7;   /* badges */
  --cobalt-line:    #3E73C2;   /* tile pattern lines on cobalt */
  --on-cobalt-soft: #CFDDF2;   /* secondary text on cobalt */

  --turquoise:      #2E9B96;   /* correct, Leitner fill — not for text */
  --turq-deep:      #1F6F6B;   /* mastered, and any turquoise text */
  --turq-dim:       #E6F2F1;   /* correct-answer ground */

  --bole:           #A93B2E;   /* wrong */
  --bole-dim:       #F7E9E7;   /* wrong-answer ground */

  --dim:            #0E2D5C;   /* behind an open sheet, at this strength */
  --dim-strength:   0.55;

  /* Shape */
  --r-slot:   7px;     /* Leitner slots */
  --r-mosaic: 8px;     /* tiles filling the Mastered screen */
  --r-tile:   12px;    /* tiles, icon squares */
  --r-input:  14px;
  --r-answer: 16px;    /* answer buttons */
  --r-card:   24px;
  --r-sheet:  28px;    /* review card, sheets */
  --r-header: 36px;    /* bottom corners of the Today header */
  --r-pill:   999px;   /* buttons, chips */

  /* Space */
  --s-1: 4px;  --s-2: 8px;   --s-3: 12px;  --s-4: 16px;
  --s-5: 24px; --s-6: 32px;  --s-7: 48px;  --s-8: 64px;
  --screen-pad: 24px;

  /* Type */
  --font-display: 'Outfit', -apple-system, system-ui, sans-serif;
  --font-body:    'Inter', -apple-system, system-ui, sans-serif;
  --font-mono:    ui-monospace, 'SF Mono', Menlo, monospace;
}
```

**Boxes.** Boxes 1–5 run from `--cobalt` to `--cobalt-5`, strongest first,
because box 1 is where the work is. Text is white on boxes 1–2 and `--ink` on
boxes 3–5. Mastered is `--turq-deep` with white text. On Progress, "known"
(boxes 3–5) and the days ahead in the week use `--bar-3`, because the palest
cobalts would vanish on a grey track or a cobalt ground. `--bar-4` and
`--bar-5` are currently unused.

**Contrast.** Text meets 4.5:1. `--turquoise` does not, either as text or
under white text, so it is only for fills, borders and marks. Turquoise text
is always `--turq-deep`.

**Spacing** is a strict 4px scale, with 24px at the sides of every screen. In
a plain design, inconsistent spacing is what reads as sloppy; there is no
decoration to hide behind.

## 3. Typography

**Outfit** for headings, big numbers and the Turkish prompt word. **Inter** for
everything else. The one exception is the answer diff and the paste box, which
use the device's own monospaced font (`--font-mono`) so letters line up.

Turkish needs ç, ğ, ı, İ, ö, ş and ü to render correctly at large sizes. A
broken or mismatched ğ is not a cosmetic problem in a language app. Outfit was
checked at 50px/600 in WebKit: it draws all of them itself. Repeat that check
before changing either font.

Both fonts are self-hosted in `fonts/` as variable woff2 files, in the latin
and latin-ext subsets. Both subsets are needed: ğ, İ and ş are in latin-ext.
The app must work offline, so never load a font from the network.

| Role | Size / weight | Font |
|---|---|---|
| Today hero | 60 / 600 | Outfit |
| Prompt word in review | 50 / 600 | Outfit |
| Screen title | 34 / 600 | Outfit |
| Section title | 18 / 600 | Outfit |
| List title | 15–17 / 600 | Inter |
| Body | 15 / 400 | Inter |
| Meta | 13 / 400–600 | Inter |
| Tab label | 11 | Inter |
| Inputs | 16 or more | Inter |

- Weights are 400, 500 and 600. Nothing heavier.
- Inputs are never below 16px while focused; smaller makes iOS zoom in. The
  paste box shows 13px at rest and 16px while in use.
- Sentence case everywhere. No uppercase labels, no title case.
- Arrows, ticks and other icons are inline SVG. The font files contain no → or
  ✓, so a typed one falls back to another font.

## 4. Signature element: the Leitner box

The one memorable thing in the app, and the reason to keep everything else
plain.

A Leitner system is physically a box with five compartments. Cards move
forward through it as they are learned and fall back to the front when
forgotten. The app makes that literal: five slots, always visible on the card
during review.

```
   ▢    ▣    ▢    ▢    ▢
   1    2    3    4    5
```

- Five slots, 28px, 6px apart, `--r-slot`, 1.5px `--line-firm` border.
- The occupied slot is filled `--turquoise`; the rest are empty.
- On a correct answer the fill **slides** to the next slot. On a wrong answer
  it falls back to slot 1, more slowly, so the fall is felt rather than merely
  observed. Timings are in §10.
- Slot 5 filled means one more correct answer masters the word.

It replaces any need for percentages, XP or level numbers during review. The
same box appears on Today as tiles and in Words as small dots. Progress
folds it into one bar (§7b).

Slots 1–2 are answered by multiple choice and slots 3–5 by typing
(`BUILD-SPEC.md` §5). **Do not mark the difficulty change on the box.** The
ramp should be felt, not announced; a visible boundary at slot 3 turns a
gentle progression into a wall to dread.

The six-month recall check reuses the box with all five slots filled and a
hairline outline around the group. It is not a sixth slot. Nothing about it
should feel like a demotion, because it isn't one.

## 5. The mastered moment

When a card leaves slot 5, the app takes over the full screen. This is the
payoff the whole system exists to deliver, and it should stop the session for
a beat.

A `--turq-dim` ground covered in tiles: 8 columns, `--r-mosaic`, alternating
`--turquoise`, `--cobalt` and `--cobalt-3`. In the middle, a white card with
*Mastered*, the word in Outfit 48 and its translation beneath. The tiles arrive
in a wave from the centre (§10).

It stays until tapped, anywhere on the screen. No confetti, no sound. The
boldness goes into scale and then stillness, so it will not become annoying by
the fiftieth time.

It is the one bold animation in the app (§10). Under reduced motion, the
finished state simply appears.

## 6. Review screen layout

Everything above the keyboard fold on a small iPhone. No tab bar and no
distractions: only a close button and the count, *6 of 18*, at the top.

The question is a white card (`--r-sheet`) with a patterned cobalt band along
its top edge. Inside, left-aligned: direction badge, prompt word, example
sentence if there is one, Leitner box. Answers sit below the card, and the
main button is a full-width pill at the bottom.

The direction badge earns its place: recognition and production feel different
to answer, and it matters to know which is being asked before reading the
prompt.

- `tr_to_en`: *Turkish → English*, `--cobalt-dim` ground, `--cobalt` text.
- `en_to_tr`: *English → Turkish*, `--turq-dim` ground, `--turq-deep` text.

Result states change the surrounding ground: `--turq-dim` for correct,
`--bole-dim` for wrong, `--paper` for a typo, with the correct spelling shown
in mono beneath the input. The ground fills the whole screen.

**Layout never moves while answering.** Between question and answer only
colour and added text change; nothing shifts, resizes or reorders. The Leitner
fill is the one thing that moves. Movement elsewhere makes the app feel
unsteady at exactly the moment attention is highest. Reserve the space for
anything that appears after the answer.

The main button reads *Check*, then *Next*, or *Finish* on the last card. A
correct answer moves on by itself after 0.8 seconds; *Next* only skips the
wait. A typo or a wrong answer waits for the tap, because it needs reading.

Turkish → English shows the example sentence from the start. English → Turkish
shows it only once answered, since it usually contains the answer.

While the keyboard is open the card is smaller and hides the example, so that
the input and *Check* stay above it. The keyboard stays open after *Check*.

Long prompts step down from 50px so that no word is cut off.

## 6a. Meet the word

The calmest screen in the app. No input, no scoring, nothing at stake.

Turkish large in `--ink` at the prompt size, English beneath at 20px and the
example sentence at 15px, both in `--ink-soft`. A single button: *Got it*.

The badge reads *New word* on `--cobalt-dim`. No Leitner box: there is no
progress to show yet, and showing an empty one implies failure.

## 6b. Multiple choice

Four options stacked, full width, at least 56px tall, `--surface` with a
`--line` hairline, `--r-answer`. Gaps of 10px: these are tapped fast on a
moving train, and a mis-tap is scored as wrong.

Tapping answers immediately, with no confirm step.

- Chosen and correct: 2px `--turquoise` border, text at 600, and a
  `--turq-deep` tick.
- Chosen and wrong: 2px `--bole` border and an X, **and** the correct
  option takes the turquoise treatment at the same time. Seeing the right
  answer next to the mistake is where the learning happens.
- The other options drop to 60% opacity rather than moving or collapsing.

## 6c. Practice mode

Must be unmistakable at a glance, or it will be mistaken for a real session
and its lack of consequence will feel like a bug.

- A persistent pill at the top: *Practice — nothing is scored*.
- **No Leitner box.** Nothing is moving; showing a static one is a lie.
- The ground stays `--paper` on correct answers rather than turning turquoise.
  Muted feedback, because nothing was won.

On Today it is a row in the list, *Practice* with *Free drill · nothing is
scored* beneath, not a second button. It is a release valve, not a feature.

## 7. Words screen

Title with *184 in your box*, search, filter chips, then a plain list on paper.

Rows are 62px, separated by `--line-soft`: Turkish at 17/600, English beneath at
14 in `--ink-soft`. On the right, two rows of five 10px squares, a compact
Leitner box for each direction (Turkish → English on top), with the occupied
square in `--cobalt`. Mastered words show a tick and *Mastered* in `--turq-deep`
instead. Tapping a row opens its detail in place, so the position in the list is
never lost.

Words are grouped by class, newest first, then *Other words*; alphabetical in
Turkish order inside each group. Each word appears once, under its newest class.

Chips: *All*, *Learning* (boxes 1–5), *Mastered*, *Slipping*. The active chip is
`--cobalt` with white text. Arriving from a box or a class adds a chip for it in
front, with a cross to clear it.

Search filters as you type, matching both fields and ignoring diacritics,
using the same `normalise()` as the matcher, so searching `gormek` finds
`görmek`.

## 7a. Adding words

Two ways in, each with one job.

**The "+" on Today** adds one word. A round button, 56×56, `--cobalt` with a
white plus and the label *Add a word*, sits bottom-right, `--s-4` above the
tab bar and clear of the safe area. It shows on Today only. Today's bottom
padding leaves room for it, so it never covers the last row. It opens the
*New word* sheet: Turkish and English, nothing else. The cursor is in Turkish
with the keyboard up from the tap itself. Return in Turkish moves to English;
Return in English adds the word. The sheet then says *Added kedi* above the
button for a moment, empties both fields and puts the cursor back in Turkish,
and stays open for the next word. A Turkish word already in the list is not
added again: the sheet says *kedi is already in your words*, in `--bole`, and
keeps what was typed. When the sheet closes, the tab underneath shows the new
words.

**The Class list tab** (clipboard icon) loads a pasted class list. It opens the
*Class list* sheet straight into the paste loader.

Both are bottom sheets over the current tab, not pages: `--paper`, `--r-sheet`
on top, a grabber, the title and a close button. Background and status bar dim
together. Editing a word uses the same sheet with all four fields: Turkish,
English, example and tags.

A sheet closes with the button, a tap on the dimmed background, a swipe down or
Escape. Because that is easy to do by accident, unsaved typing is kept for the
next opening, and an edit with changes asks before discarding them.

The paste box and the pairs read from it share one screen and update together.
Every pair has a tick box and can be edited in place. Duplicates start unticked
and say *already in*. The small swap icon turns one pair around; *Swap all*
turns them all. Lines that could not be read are listed, never dropped quietly.

After saving a class list, the sheet closes and the tab underneath says what
was added.

## 7b. Progress

The tab answers *what's coming this week?* first, then *how far am I?* It
doesn't repeat the box from Today. Top to bottom:

- **This week's reviews.** A `--cobalt` card (`--r-card`).
  - *This week's reviews* in `--on-cobalt-soft`, with *N-day streak* on the
    right once the streak is 2 or more.
  - The cards due today in Outfit 56, overdue included: the same number as
    Today's *N to review*. Then *today*.
  - Seven bars, today and the next six days, labelled *Mon*, *Tue*… with the
    count above each.
    - Today's bar is `--surface` and its label is bold. The others are
      `--bar-3`.
    - Heights are relative to the fullest of the seven, and never below a 6px
      sliver.
  - *Review today's N →* starts a review like Today's button. The review
    screen slides in, because the growing header is Today's alone. When
    nothing is due, the button gives way to a quiet *All done for today*.
- **One line under the card,** from `reviewHint()`:
  - *Today is your heaviest day.* when no day ahead has more.
  - *Once it's under 10, new words start coming in again: N are waiting.*
    when at least `DEFAULTS.reviewTarget` cards are due.
  - *New words join your next review: N are waiting.* when fewer are due.
  - Nothing about new words when none are waiting.
- **Your N words.** A white card.
  - *N started* on the right.
  - One bar across every word: mastered `--turq-deep`, known (boxes 3–5)
    `--bar-3`, learning (boxes 1–2) `--cobalt`, and the grey track for words
    not met yet. Empty groups take no space.
  - *Learning 49 · Known 0 · Mastered 0 · Not met yet 393*, where a number
    never wraps away from its label.
  - Under a hairline, a flag and the milestone:
    - *First mastered word: late February* until a word is mastered. This is
      the earliest date any card could get there if every answer were right,
      shown as early, mid or late in the month. The exact date is in the
      accessible label.
    - After that, *N mastered · +M in December*. The *+M* part is left out
      when M is 0.
- **Keep slipping.** Only shown when words are slipping: up to five rows of
  Turkish and English. *See all* opens Words on the Slipping filter.
- **Your classes,** newest first.
  - *+42 words in December* underneath the title, left out when it is zero.
  - 56px rows divided by hairlines: *Class · 18 Dec* in bold, then
    *14 words · 9 started*. On the right, a short thin bar (started out of
    total, `--cobalt` on the track) and the percentage.
  - The three newest are shown. *Show all* opens the rest in place.
  - Tapping a row opens Words on that class.
- **Your data:** account, sync, export, import and erase, quietly at the
  bottom.

The streak counts days with at least one scheduled answer or a new word met.
Practice doesn't count. Like all of `meta`, it is kept per device.

On the first open of the day, the sections rise in 14px, 60ms apart, as on
Today.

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

## 10. Motion

Motion explains where things came from or rewards an answer. It never
decorates.

- Durations are 150–320ms, ease-out, unless listed below. Only the bottom
  sheet uses a spring. Nothing loops or moves on its own in the background.

| Moment | Motion |
|---|---|
| Tab switch | Cross-fade, 180ms |
| Going deeper (Today → Practice) | New screen slides in from the right, 280ms. Closing, finishing or going back reverses it, for every review |
| Start review | The cobalt Today header grows into the review screen, 320ms: both share one `view-transition-name`, and the area between them is cobalt, so no text stretches; `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| Sheet opens (New word, Class list, Edit) | Slides up, 360ms, `cubic-bezier(0.3, 1.25, 0.4, 1)`; background dims to `rgba(14,45,92,0.55)` |
| Sheet closes | Slides down, 220ms, ease-in |
| Answer | The chosen option's border and the answer ground change colour in 150–200ms; the tick draws itself from left to right in 220ms |
| Leitner fill, right | Slides to the next slot, 220ms |
| Leitner fill, wrong | Falls to slot 1, 320ms, slower on purpose |
| Next card | The card and its options slide in from the right, 280ms. The top row, the main button and the typing input stay still |
| Today, first open of the day | Sections fade up 14px, about 60ms apart; box tiles pop in, 30ms apart. Once per day only |
| Progress, first open of the day | Sections fade up 14px, 60ms apart. Once per day only |
| Mastered | Tiles fill the screen in a wave from the centre, about 45ms per tile of distance, 420ms each; the word card pops in at 700ms |

Start review from the Today header uses the growing header in place of the
slide. The slide is for other ways into a review, such as Practice.

- Animate only `transform`, `opacity` and `clip-path`. The colour changes of an
  answer are the one exception.
- Motion never blocks a tap. Touching the screen during a screen change shows
  the new screen at once. The 0.4s guard against double taps after an answer
  is separate, and stays.
- Word details open in place in Words, so nothing slides there.

Under `prefers-reduced-motion`, every animation and transition becomes
instant. Nothing else changes.
