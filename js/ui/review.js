import { listCards, listWords, getMeta, saveCard, bumpIntroducedToday } from '../db.js';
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
import { firstAlt, escapeHtml } from './format.js';

const AUTO_ADVANCE_MS = 800;
const MASTERED_HOLD_MS = 2500;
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
    ? '<span class="badge badge-tr">TR &rarr; EN</span>'
    : '<span class="badge badge-en">EN &rarr; TR</span>';
}

function leitnerBoxHtml(level) {
  const mastered = level >= LEVEL_MASTERED;
  const slot = Math.max(1, Math.min(5, level));
  return `
    <div class="leitner-box ${mastered ? 'leitner-box-mastered' : ''}" data-level="${level}">
      <div class="leitner-slots">
        ${Array.from({ length: 5 }, () => '<div class="leitner-slot"></div>').join('')}
      </div>
      ${mastered ? '' : `<div class="leitner-fill" style="transform: translateX(${(slot - 1) * 32}px)"></div>`}
    </div>
  `;
}

function updateBoxLevel(root, newLevel) {
  const box = root.querySelector('.leitner-box');
  if (!box) return;
  const mastered = newLevel >= LEVEL_MASTERED;
  box.classList.toggle('leitner-box-mastered', mastered);
  const fill = box.querySelector('.leitner-fill');
  if (mastered) {
    if (fill) fill.remove();
  } else {
    const slot = Math.max(1, Math.min(5, newLevel));
    if (fill) fill.style.transform = `translateX(${(slot - 1) * 32}px)`;
  }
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
    location.hash = '#/today';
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

  function clearKeyHandler() {
    if (activeKeyHandler) {
      document.removeEventListener('keydown', activeKeyHandler);
      activeKeyHandler = null;
    }
  }

  function wordFor(card) {
    return words.find(w => w.id === card.word_id);
  }

  async function next() {
    index++;
    if (index >= queue.length) {
      location.hash = '#/today';
      return;
    }
    showEntry();
  }

  function showEntry() {
    clearKeyHandler();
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

  function screenShell(inner, progressLabel) {
    root.innerHTML = `
      <div class="screen session-screen" id="session-shell">
        <div class="session-progress">${progressLabel}</div>
        ${inner}
      </div>
    `;
    return root.querySelector('#session-shell');
  }

  function renderIntroduce(entry, word) {
    screenShell(
      `
      <span class="badge badge-new">New word</span>
      <div class="prompt-word">${escapeHtml(firstAlt(word.tr))}</div>
      <div class="prompt-en">${escapeHtml(firstAlt(word.en))}</div>
      ${word.example ? `<div class="prompt-example">${escapeHtml(word.example)}</div>` : ''}
      <button type="button" class="btn-primary" id="got-it">Got it</button>
    `,
      `${index + 1} / ${queue.length}`
    );

    root.querySelector('#got-it').addEventListener(
      'click',
      async () => {
        const updated = introduce(entry.card, today);
        await saveCard(updated);
        await bumpIntroducedToday(today);
        next();
      },
      { once: true }
    );
  }

  function showMasteredCelebration(shell, word) {
    shell.classList.remove('result-correct', 'result-wrong', 'result-typo');
    shell.classList.add('result-correct');
    shell.innerHTML = `
      <div class="prompt-word">${escapeHtml(firstAlt(word.tr))}</div>
      <div class="prompt-en">${escapeHtml(firstAlt(word.en))}</div>
      <div class="mastered-tag">mastered</div>
    `;
    setTimeout(next, MASTERED_HOLD_MS);
  }

  async function finishAnswer(shell, entry, wasCorrect, resultKind) {
    const previousLevel = entry.card.level;
    let preview;

    if (opts.practice) {
      preview = recordPracticeResult(entry.card, wasCorrect);
      await saveCard(preview);
    } else {
      preview = applyReview(entry.card, wasCorrect, today);
      if (entry.scheduled) await saveCard(preview);
    }
    entry.card = preview;

    const justMastered = !opts.practice && wasCorrect && previousLevel === 5 && preview.level === LEVEL_MASTERED;
    if (justMastered) {
      showMasteredCelebration(shell, wordFor(preview));
      return;
    }

    if (!opts.practice) updateBoxLevel(shell, preview.level);
    shell.classList.remove('result-correct', 'result-wrong', 'result-typo');
    if (!(opts.practice && resultKind === 'correct')) {
      shell.classList.add(`result-${resultKind}`);
    }

    if (resultKind === 'correct') {
      setTimeout(next, AUTO_ADVANCE_MS);
    } else {
      const continueBtn = document.createElement('button');
      continueBtn.type = 'button';
      continueBtn.className = 'btn-quiet result-continue';
      continueBtn.textContent = 'Continue';
      continueBtn.addEventListener('click', next, { once: true });
      shell.appendChild(continueBtn);
    }
  }

  function renderChoice(entry, word, distractorWords) {
    const answerField = entry.card.direction === 'tr_to_en' ? 'en' : 'tr';
    const shownField = entry.card.direction === 'tr_to_en' ? 'tr' : 'en';
    const correctText = firstAlt(word[answerField]);
    const options = shuffle([
      { text: correctText, correct: true },
      ...distractorWords.map(w => ({ text: firstAlt(w[answerField]), correct: false }))
    ]);

    const shell = screenShell(
      `
      ${opts.practice ? PRACTICE_PILL : directionBadge(entry.card.direction)}
      ${opts.practice ? '' : leitnerBoxHtml(entry.card.level)}
      <div class="prompt-word">${escapeHtml(firstAlt(word[shownField]))}</div>
      <div class="choice-options">
        ${options
          .map(
            (o, i) =>
              `<button type="button" class="choice-option" data-index="${i}" data-correct="${o.correct}">${escapeHtml(o.text)}</button>`
          )
          .join('')}
      </div>
    `,
      `${index + 1} / ${queue.length}`
    );

    function handleKey(e) {
      const n = Number(e.key);
      if (n < 1 || n > options.length) return;
      const btn = shell.querySelector(`.choice-option[data-index="${n - 1}"]`);
      if (btn && !btn.disabled) btn.click();
    }
    activeKeyHandler = handleKey;
    document.addEventListener('keydown', handleKey);

    shell.querySelectorAll('.choice-option').forEach(btn => {
      btn.addEventListener(
        'click',
        async () => {
          clearKeyHandler();
          shell.querySelectorAll('.choice-option').forEach(b => (b.disabled = true));
          const wasCorrect = btn.dataset.correct === 'true';
          btn.classList.add(wasCorrect ? 'choice-correct' : 'choice-wrong');
          if (!wasCorrect) {
            shell.querySelector('.choice-option[data-correct="true"]').classList.add('choice-correct');
          } else {
            shell.querySelectorAll('.choice-option').forEach(b => {
              if (b !== btn) b.classList.add('choice-faded');
            });
          }
          await finishAnswer(shell, entry, wasCorrect, wasCorrect ? 'correct' : 'wrong');
        },
        { once: true }
      );
    });
  }

  function renderType(entry, word) {
    const answerField = entry.card.direction === 'tr_to_en' ? 'en' : 'tr';
    const shownField = entry.card.direction === 'tr_to_en' ? 'tr' : 'en';

    const shell = screenShell(
      `
      ${opts.practice ? PRACTICE_PILL : directionBadge(entry.card.direction)}
      ${opts.practice ? '' : leitnerBoxHtml(entry.card.level)}
      <div class="prompt-word">${escapeHtml(firstAlt(word[shownField]))}</div>
      <form id="type-form" class="type-form">
        <input id="type-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" autofocus>
        <button type="submit" class="btn-primary">Check</button>
      </form>
      <div id="type-feedback"></div>
    `,
      `${index + 1} / ${queue.length}`
    );

    const form = shell.querySelector('#type-form');
    const input = shell.querySelector('#type-input');
    input.focus();

    form.addEventListener(
      'submit',
      async e => {
        e.preventDefault();
        input.disabled = true;
        form.querySelector('button').disabled = true;

        const typed = input.value;
        const res = checkAnswer(typed, word[answerField]);
        const wasCorrect = res.result !== 'wrong';
        const feedback = shell.querySelector('#type-feedback');

        if (res.result === 'wrong') {
          feedback.innerHTML = `<div class="answer-reveal">${escapeHtml(res.canonical)}</div>`;
        } else if (res.result === 'typo') {
          feedback.innerHTML = `
            <div class="diff-typed">${escapeHtml(typed.trim())}</div>
            <div class="diff-canonical">${diffCanonical(typed.trim(), res.canonical)}</div>
          `;
        }

        await finishAnswer(shell, entry, wasCorrect, res.result);
      },
      { once: true }
    );
  }

  showEntry();
}
