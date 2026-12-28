import { listCards, listWords, getMeta, saveCard, bumpIntroducedToday, recordStudyDay } from '../db.js';
import {
  applyReview,
  introduce,
  pickDistractors,
  buildSession,
  buildPracticeQueue,
  recordPracticeResult,
  todayString,
  LEVEL_MASTERED
} from '../scheduler.js';
import { checkAnswer } from '../matcher.js';
import { go } from '../motion.js';
import { firstAlt, escapeHtml } from './format.js';
import { ICONS } from './icons.js';
import { setStatusBarColor } from './nav.js';
import { tilePattern } from './pattern.js';

const AUTO_ADVANCE_MS = 800;
// The main button changes job in place (Check becomes Next), so a double tap
// would skip the correction before it could be read.
const DOUBLE_TAP_MS = 400;
const SLOT_STEP_PX = 34;
const PROMPT_SIZES = [50, 40, 32, 26];
// Below this much visible height a keyboard is up, and the card has to shrink
// for the input and Check to fit above it.
const COMPACT_HEIGHT_PX = 520;
const MASTERED_COLUMNS = 8;
const MASTERED_COLORS = ['turquoise', 'cobalt', 'cobalt-3'];
const GROUNDS = { correct: '--turq-dim', wrong: '--bole-dim', typo: '--paper' };
const PRACTICE_PILL = '<span class="pill">Practice — nothing is scored</span>';

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function directionBadge(direction) {
  return direction === 'tr_to_en'
    ? `<span class="badge badge-tr">Turkish ${ICONS.arrow} English</span>`
    : `<span class="badge badge-en">English ${ICONS.arrow} Turkish</span>`;
}

function slotOffset(level) {
  return `translateX(${(Math.max(1, Math.min(5, level)) - 1) * SLOT_STEP_PX}px)`;
}

// The fill is always present, only hidden while all five slots are filled, so
// a failed six-month check still has something to drop back with.
function leitnerBoxHtml(level) {
  return `
    <div class="leitner-box ${level >= LEVEL_MASTERED ? 'leitner-box-mastered' : ''}">
      <div class="leitner-slots">
        ${Array.from({ length: 5 }, () => '<div class="leitner-slot"></div>').join('')}
      </div>
      <div class="leitner-fill" style="transform: ${slotOffset(level)}"></div>
    </div>
  `;
}

function updateBoxLevel(root, newLevel) {
  const box = root.querySelector('.leitner-box');
  if (!box) return;
  box.classList.toggle('leitner-box-mastered', newLevel >= LEVEL_MASTERED);
  box.querySelector('.leitner-fill').style.transform = slotOffset(newLevel);
}

// Steps the prompt down until no word is cut off and it takes two lines at
// most. Measured rather than guessed from length: "mmm" is far wider than "ili".
function fitPrompt(prompt) {
  for (const size of PROMPT_SIZES) {
    prompt.style.setProperty('--prompt-size', `${size}px`);
    const lines = Math.round(prompt.offsetHeight / parseFloat(getComputedStyle(prompt).lineHeight));
    if (prompt.scrollWidth <= prompt.clientWidth && lines <= 2) return;
  }
  prompt.classList.add('prompt-word-break');
}

// iOS lays the keyboard over the page without resizing it. Following the
// visible height keeps the input and the main button above the keyboard.
function followKeyboard(shell) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  function fit() {
    if (!shell.isConnected) {
      viewport.removeEventListener('resize', fit);
      return;
    }
    shell.style.setProperty('--visible-height', `${viewport.height}px`);
    shell.classList.toggle('review-compact', viewport.height < COMPACT_HEIGHT_PX);
    window.scrollTo(0, 0);
  }
  viewport.addEventListener('resize', fit);
  fit();
}

// Wagner-Fischer with backtrace, used only to highlight where a typed
// answer differs from the canonical spelling (matcher.md §3).
function diffCanonical(typed, canonical) {
  const m = typed.length;
  const n = canonical.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = typed[i - 1] === canonical[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  let i = m;
  let j = n;
  const ops = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && typed[i - 1] === canonical[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      ops.unshift({ type: 'match', ch: canonical[j - 1] });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.unshift({ type: 'diff', ch: canonical[j - 1] });
      i--;
      j--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      ops.unshift({ type: 'diff', ch: canonical[j - 1] });
      j--;
    } else {
      i--;
    }
  }
  return ops
    .map(op => (op.type === 'diff' ? `<mark>${escapeHtml(op.ch)}</mark>` : escapeHtml(op.ch)))
    .join('');
}

export async function renderSession(root) {
  const today = todayString();
  const [cards, words, meta] = await Promise.all([listCards(), listWords(), getMeta()]);
  const queue = buildSession(cards, words, today, meta);

  if (queue.length === 0) {
    go('/today', null);
    return;
  }

  await runQueue(root, queue, words, today, { practice: false });
}

export async function renderPractice(root) {
  const [cards, words] = await Promise.all([listCards(), listWords()]);
  const queue = buildPracticeQueue(cards);

  if (queue.length === 0) {
    root.innerHTML = `
      <div class="screen today-screen">
        <h1 class="screen-title">Practice</h1>
        <p class="today-finished">Not enough words in active review yet — practice draws from words at levels 1–5.</p>
        <a class="btn-primary" href="#/today">Back</a>
      </div>
    `;
    return;
  }

  await runQueue(root, queue, words, todayString(), { practice: true });
}

async function runQueue(root, queue, words, today, opts) {
  let index = 0;
  let activeKeyHandler = null;
  let advanceTimer = null;

  function clearKeyHandler() {
    if (activeKeyHandler) {
      document.removeEventListener('keydown', activeKeyHandler);
      activeKeyHandler = null;
    }
  }

  function wordFor(card) {
    return words.find(w => w.id === card.word_id);
  }

  function next() {
    clearTimeout(advanceTimer);
    // Closed mid-answer: the session must not pull the user back.
    if (!root.isConnected) return;
    index++;
    if (index >= queue.length) {
      go('/today', 'back');
      return;
    }
    showEntry();
  }

  function showEntry() {
    clearKeyHandler();
    setStatusBarColor('--paper');
    window.scrollTo(0, 0);
    const entry = queue[index];
    const word = wordFor(entry.card);
    if (!word) {
      next();
      return;
    }
    if (entry.mode === 'introduce') {
      renderIntroduce(entry, word);
    } else if (entry.mode === 'choice') {
      const distractors = pickDistractors(entry.card, words, 3);
      if (distractors === 'type') {
        renderType(entry, word);
      } else {
        renderChoice(entry, word, distractors);
      }
    } else {
      renderType(entry, word);
    }
  }

  // One frame for every kind of entry, so the card and the main button sit in
  // the same place throughout. `card` is the card's content.
  function screenShell({ card, answers = '', button }) {
    root.innerHTML = `
      <div class="review ${index > 0 ? 'review-next' : ''}">
        <div class="review-top">
          <button type="button" class="review-close" aria-label="Close">${ICONS.cross}</button>
          <p class="review-count">${index + 1} of ${queue.length}</p>
        </div>
        <div class="review-card">
          ${tilePattern({ id: 'iznik-band', className: 'review-band', scale: 0.5 })}
          <div class="review-card-body">${card}</div>
        </div>
        ${answers}
        <div class="review-bottom">${button}</div>
      </div>
    `;
    const shell = root.querySelector('.review');
    shell.querySelector('.review-close').addEventListener('click', () => {
      clearTimeout(advanceTimer);
      clearKeyHandler();
      go('/today', 'back');
    });
    fitPrompt(shell.querySelector('.prompt-word'));
    return shell;
  }

  function questionCardHtml(entry, word) {
    const asksEnglish = entry.card.direction === 'tr_to_en';
    // The Turkish example usually contains the Turkish answer, so that
    // direction keeps its space and shows it once answered.
    const example = word.example
      ? `<p class="prompt-example ${asksEnglish ? '' : 'prompt-example-held'}" lang="tr">${escapeHtml(word.example)}</p>`
      : '';
    return `
      ${opts.practice ? PRACTICE_PILL : directionBadge(entry.card.direction)}
      <h1 class="prompt-word" lang="${asksEnglish ? 'tr' : 'en'}">${escapeHtml(firstAlt(word[asksEnglish ? 'tr' : 'en']))}</h1>
      ${example}
      ${opts.practice ? '' : leitnerBoxHtml(entry.card.level)}
    `;
  }

  function renderIntroduce(entry, word) {
    const shell = screenShell({
      card: `
        <span class="badge badge-new">New word</span>
        <h1 class="prompt-word" lang="tr">${escapeHtml(firstAlt(word.tr))}</h1>
        <p class="prompt-en">${escapeHtml(firstAlt(word.en))}</p>
        ${word.example ? `<p class="prompt-example" lang="tr">${escapeHtml(word.example)}</p>` : ''}
      `,
      button: '<button type="button" class="btn-main">Got it</button>'
    });

    shell.querySelector('.btn-main').addEventListener(
      'click',
      async () => {
        const updated = introduce(entry.card, today);
        await saveCard(updated);
        await bumpIntroducedToday(today);
        await recordStudyDay(today);
        next();
      },
      { once: true }
    );
  }

  // Tap anywhere, so the whole screen is one button.
  function showMastered(word) {
    const columnWidth = window.innerWidth / MASTERED_COLUMNS;
    const rows = Math.ceil(window.innerHeight / columnWidth) + 1;
    const tiles = Array.from({ length: rows * MASTERED_COLUMNS }, (_, i) => {
      const row = Math.floor(i / MASTERED_COLUMNS);
      const column = i % MASTERED_COLUMNS;
      const color = MASTERED_COLORS[(row + column) % MASTERED_COLORS.length];
      const distance = Math.hypot(row - (rows - 1) / 2, column - (MASTERED_COLUMNS - 1) / 2);
      return `<span class="mastered-tile mastered-tile-${color}" style="--distance: ${distance.toFixed(2)}"></span>`;
    }).join('');

    root.innerHTML = `
      <button type="button" class="mastered">
        <span class="mastered-tiles" aria-hidden="true">${tiles}</span>
        <span class="mastered-card">
          <span class="mastered-tag">Mastered</span>
          <span class="prompt-word" lang="tr">${escapeHtml(firstAlt(word.tr))}</span>
          <span class="prompt-en">${escapeHtml(firstAlt(word.en))}</span>
        </span>
      </button>
    `;
    setStatusBarColor('--turq-dim');
    window.scrollTo(0, 0);
    const screen = root.querySelector('.mastered');
    fitPrompt(screen.querySelector('.prompt-word'));
    const shownAt = performance.now();
    screen.addEventListener('click', () => {
      if (performance.now() - shownAt >= DOUBLE_TAP_MS) next();
    });
    screen.focus({ preventScroll: true });
  }

  // Scores the answer, then shows the result. Resolves to the function that
  // moves on, or null if the mastered screen has taken over.
  async function finishAnswer(shell, entry, wasCorrect, resultKind) {
    const previousLevel = entry.card.level;
    let preview;

    if (opts.practice) {
      preview = recordPracticeResult(entry.card, wasCorrect);
      await saveCard(preview);
    } else {
      preview = applyReview(entry.card, wasCorrect, today);
      if (entry.scheduled) {
        await saveCard(preview);
        await recordStudyDay(today);
      }
    }
    entry.card = preview;
    if (!shell.isConnected) return null;

    const justMastered = !opts.practice && wasCorrect && previousLevel === 5 && preview.level === LEVEL_MASTERED;
    if (justMastered) {
      showMastered(wordFor(preview));
      return null;
    }

    if (!opts.practice) updateBoxLevel(shell, preview.level);
    shell.classList.add('answered', `answered-${resultKind}`);
    if (!(opts.practice && resultKind === 'correct')) {
      shell.classList.add(`result-${resultKind}`);
      setStatusBarColor(GROUNDS[resultKind]);
    }
    shell.querySelector('.btn-main').textContent = index === queue.length - 1 ? 'Finish' : 'Next';

    if (resultKind === 'correct') advanceTimer = setTimeout(next, AUTO_ADVANCE_MS);

    const shownAt = performance.now();
    return () => {
      if (performance.now() - shownAt >= DOUBLE_TAP_MS) next();
    };
  }

  function renderChoice(entry, word, distractorWords) {
    const answerField = entry.card.direction === 'tr_to_en' ? 'en' : 'tr';
    const correctText = firstAlt(word[answerField]);
    const options = shuffle([
      { text: correctText, correct: true },
      ...distractorWords.map(w => ({ text: firstAlt(w[answerField]), correct: false }))
    ]);

    // data-text draws an invisible bold copy behind the text, so an option
    // that would wrap once bold already has the room for it.
    const shell = screenShell({
      card: questionCardHtml(entry, word),
      answers: `
        <div class="choice-options" lang="${answerField}">
          ${options
            .map(
              (o, i) => `
                <button type="button" class="choice-option" data-index="${i}" data-correct="${o.correct}">
                  <span class="choice-text" data-text="${escapeHtml(o.text)}"><span>${escapeHtml(o.text)}</span></span>
                  <span class="choice-mark"></span>
                </button>`
            )
            .join('')}
        </div>`,
      button: '<button type="button" class="btn-main btn-main-held">Next</button>'
    });
    const buttons = [...shell.querySelectorAll('.choice-option')];
    const mainBtn = shell.querySelector('.btn-main');

    function handleKey(e) {
      if (!shell.isConnected) {
        clearKeyHandler();
        return;
      }
      const n = Number(e.key);
      if (n < 1 || n > options.length) return;
      const btn = shell.querySelector(`.choice-option[data-index="${n - 1}"]`);
      if (btn && !btn.disabled) btn.click();
    }
    activeKeyHandler = handleKey;
    document.addEventListener('keydown', handleKey);

    function mark(btn, className, icon, label) {
      btn.classList.add(className);
      btn.querySelector('.choice-mark').innerHTML = `<span role="img" aria-label="${label}">${icon}</span>`;
    }

    buttons.forEach(btn => {
      btn.addEventListener(
        'click',
        async () => {
          clearKeyHandler();
          const wasCorrect = btn.dataset.correct === 'true';
          buttons.forEach(b => {
            b.disabled = true;
            if (b.dataset.correct === 'true') mark(b, 'choice-correct', ICONS.tick, 'Correct answer');
            else if (b === btn) mark(b, 'choice-wrong', ICONS.cross, 'Your answer');
            else b.classList.add('choice-faded');
          });
          const advance = await finishAnswer(shell, entry, wasCorrect, wasCorrect ? 'correct' : 'wrong');
          if (!advance) return;
          mainBtn.classList.remove('btn-main-held');
          mainBtn.addEventListener('click', advance);
          mainBtn.focus({ preventScroll: true });
        },
        { once: true }
      );
    });
  }

  function renderType(entry, word) {
    const answerField = entry.card.direction === 'tr_to_en' ? 'en' : 'tr';

    const shell = screenShell({
      card: questionCardHtml(entry, word),
      answers: `
        <form id="type-form" class="type-form">
          <input id="type-input" type="text" lang="${answerField}" aria-label="Your answer" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <p class="type-feedback" role="status"></p>
        </form>`,
      button: '<button type="submit" form="type-form" class="btn-main">Check</button>'
    });

    const form = shell.querySelector('#type-form');
    const input = shell.querySelector('#type-input');
    const feedback = shell.querySelector('.type-feedback');
    let answered = false;
    let advance = null;

    // Once answered the input keeps focus but ignores edits. Disabling it
    // would close the keyboard, and everything above it would move.
    input.addEventListener('beforeinput', e => {
      if (answered) e.preventDefault();
    });
    shell.querySelector('.btn-main').addEventListener('mousedown', e => e.preventDefault());

    followKeyboard(shell);
    input.focus({ preventScroll: true });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (answered) {
        if (advance) advance();
        return;
      }
      answered = true;

      const typed = input.value;
      const res = checkAnswer(typed, word[answerField]);
      if (res.result === 'wrong') {
        feedback.textContent = res.canonical;
      } else if (res.result === 'typo') {
        feedback.innerHTML = diffCanonical(typed.trim(), res.canonical);
      }

      advance = await finishAnswer(shell, entry, res.result !== 'wrong', res.result);
    });
  }

  showEntry();
}
