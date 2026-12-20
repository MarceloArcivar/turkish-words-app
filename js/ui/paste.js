import { addWords, listWords } from '../db.js';
import { parseList } from '../listparser.js';
import { normalise } from '../matcher.js';
import { todayString } from '../scheduler.js';
import { firstAlt, escapeHtml, plural } from './format.js';
import { ICONS } from './icons.js';

// Kept between openings, so closing the sheet by accident costs nothing.
// `tag` is null until it is edited, so the default follows the date.
let draft = emptyDraft();

// Each row: { tr, en, choice, ticked, turkishFirst, source }. `choice` is null
// until the checkbox is tapped, so the default tick can keep following the
// row as its Turkish side is edited or swapped.
function emptyDraft() {
  return { text: '', rows: [], unreadable: [], tag: null };
}

function trKey(tr) {
  return normalise(firstAlt(tr));
}

// The parser reports each pair by language, not by where it stood in the
// line, so the order is read back from the line itself.
function isTurkishFirst(sourceLine, { tr, en }) {
  return sourceLine.lastIndexOf(firstAlt(en)) >= sourceLine.indexOf(firstAlt(tr));
}

// Runs on every keystroke. Rows whose source line gave the same pair as
// before keep their edits, ticks and swaps.
function readText(text, existingWords) {
  const previous = new Map();
  draft.rows.forEach(row => {
    if (!previous.has(row.source)) previous.set(row.source, []);
    previous.get(row.source).push(row);
  });

  const lines = text.split(/\r\n|[\r\n\u2028\u2029]/);
  const { pairs, unreadable } = parseList(text, existingWords);
  draft.text = text;
  draft.unreadable = unreadable;
  draft.rows = pairs.map(({ line, tr, en }) => {
    const source = `${tr}\n${en}`;
    const kept = previous.get(source)?.shift();
    if (kept) return kept;
    const turkishFirst = isTurkishFirst(lines[line - 1].normalize('NFC'), { tr, en });
    return { tr, en, choice: null, ticked: false, turkishFirst, source };
  });
}

function orderLabel(rows) {
  if (rows.every(r => r.turkishFirst)) return 'Turkish first';
  if (rows.every(r => !r.turkishFirst)) return 'English first';
  return 'Mixed order';
}

function rowHtml(row, i) {
  const attrs = 'type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
  return `
    <li class="paste-row" data-index="${i}">
      <label class="paste-tick"><input type="checkbox" data-field="ticked" aria-label="Add pair ${i + 1}"><span>${ICONS.tick}</span></label>
      <input ${attrs} class="paste-input paste-input-tr" data-field="tr" lang="tr" aria-label="Turkish, pair ${i + 1}" value="${escapeHtml(row.tr)}">
      <input ${attrs} class="paste-input" data-field="en" lang="en" aria-label="English, pair ${i + 1}" value="${escapeHtml(row.en)}">
      <button type="button" class="paste-swap" data-action="swap" aria-label="Swap pair ${i + 1}">${ICONS.swap}</button>
      <span class="paste-note" data-note hidden></span>
    </li>`;
}

// Paste and check on one screen. Nothing is written until "Add N words".
export async function renderPastePane(root, { onSaved }) {
  const existingWords = await listWords();
  const existingKeys = new Set(existingWords.map(w => trKey(w.tr)).filter(Boolean));

  root.innerHTML = `
    <div class="sheet-pane">
      <div class="sheet-scroll">
        <label class="field">
          <span class="field-label">Your teacher&rsquo;s list</span>
          <textarea id="paste-text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="komşu : neighbour"></textarea>
        </label>
        <div id="paste-empty" class="paste-empty">
          <button type="button" class="btn-outline" id="paste-clipboard" hidden>Paste from clipboard</button>
          <p class="field-hint">One pair per line, in either order. You check everything before it is added.</p>
          <p id="paste-error" class="field-hint warning-text" role="alert" hidden></p>
        </div>
        <div id="paste-result" class="paste-result" hidden>
          <div class="paste-toolbar">
            <p class="paste-found" role="status"><b id="paste-count"></b><span id="paste-order"></span></p>
            <button type="button" class="btn-outline" id="paste-swap-all">${ICONS.swap}Swap all</button>
          </div>
          <ul id="paste-rows" class="paste-rows"></ul>
          <div id="paste-unreadable"></div>
          <label class="tag-field">
            <span>Tag</span>
            <input id="paste-tag" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          </label>
        </div>
      </div>
      <div class="sheet-foot">
        <p id="save-error" class="field-hint warning-text" role="alert" hidden></p>
        <button type="button" class="btn-main" id="paste-add"></button>
      </div>
    </div>
  `;

  const textInput = root.querySelector('#paste-text');
  const emptyEl = root.querySelector('#paste-empty');
  const pasteError = root.querySelector('#paste-error');
  const clipboardBtn = root.querySelector('#paste-clipboard');
  const resultEl = root.querySelector('#paste-result');
  const swapAllBtn = root.querySelector('#paste-swap-all');
  const rowList = root.querySelector('#paste-rows');
  const unreadableEl = root.querySelector('#paste-unreadable');
  const tagInput = root.querySelector('#paste-tag');
  const saveError = root.querySelector('#save-error');
  const addBtn = root.querySelector('#paste-add');

  function refreshRows() {
    const seen = new Set();
    draft.rows.forEach((row, i) => {
      const key = trKey(row.tr);
      const complete = Boolean(key && normalise(row.en));
      let note = '';
      if (!complete) note = 'incomplete';
      else if (existingKeys.has(key)) note = 'already in';
      else if (seen.has(key)) note = 'repeated';
      if (complete) seen.add(key);
      row.ticked = complete && (row.choice ?? !note);

      const el = rowList.children[i];
      const checkbox = el.querySelector('[data-field="ticked"]');
      checkbox.checked = row.ticked;
      checkbox.disabled = !complete;
      const noteEl = el.querySelector('[data-note]');
      noteEl.textContent = note;
      noteEl.hidden = !note;
      el.querySelector('[data-action="swap"]').hidden = Boolean(note);
      el.classList.toggle('paste-row-off', !row.ticked);
    });

    const found = draft.rows.length;
    root.querySelector('#paste-count').textContent = found ? `${plural(found, 'pair')} found` : 'No pairs found';
    root.querySelector('#paste-order').textContent = found ? ` · ${orderLabel(draft.rows)}` : '';

    const count = draft.rows.filter(r => r.ticked).length;
    addBtn.textContent = count ? `Add ${plural(count, 'word')}` : 'Add words';
    addBtn.disabled = count === 0;
  }

  function showResult() {
    const { text, rows, unreadable } = draft;
    const hasText = Boolean(text.trim());
    emptyEl.hidden = hasText;
    resultEl.hidden = !hasText;
    rowList.hidden = rows.length === 0;
    swapAllBtn.hidden = rows.length === 0;
    rowList.innerHTML = rows.map(rowHtml).join('');
    unreadableEl.innerHTML = unreadable.length
      ? `<p class="field-label">${plural(unreadable.length, 'line')} not read as a pair</p>
         <ul class="paste-unreadable-list">${unreadable.map(u => `<li>${escapeHtml(u.text)}</li>`).join('')}</ul>`
      : '';
    refreshRows();
  }

  function setText(text) {
    pasteError.hidden = true;
    readText(text, existingWords);
    showResult();
  }

  function swapRow(i) {
    const row = draft.rows[i];
    [row.tr, row.en] = [row.en, row.tr];
    row.turkishFirst = !row.turkishFirst;
    rowList.children[i].querySelector('[data-field="tr"]').value = row.tr;
    rowList.children[i].querySelector('[data-field="en"]').value = row.en;
  }

  textInput.addEventListener('input', () => setText(textInput.value));

  // Pasting into an empty box is the whole job done: put the keyboard away
  // so the pairs underneath can be seen.
  textInput.addEventListener('paste', () => {
    if (textInput.value.trim()) return;
    setTimeout(() => {
      textInput.blur();
      textInput.scrollTop = 0;
    });
  });

  if (navigator.clipboard?.readText) {
    clipboardBtn.hidden = false;
    clipboardBtn.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) throw new Error('empty clipboard');
        textInput.value = text;
        setText(text);
      } catch {
        // Also the path when iOS's own paste prompt is dismissed.
        pasteError.textContent = 'Nothing was pasted. You can paste into the box instead.';
        pasteError.hidden = false;
      }
    });
  }

  swapAllBtn.addEventListener('click', () => {
    draft.rows.forEach((_, i) => swapRow(i));
    refreshRows();
  });

  rowList.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="swap"]');
    if (!btn) return;
    swapRow(Number(btn.closest('.paste-row').dataset.index));
    refreshRows();
  });

  rowList.addEventListener('input', e => {
    const { field } = e.target.dataset;
    const row = draft.rows[Number(e.target.closest('.paste-row').dataset.index)];
    if (field === 'ticked') row.choice = e.target.checked;
    else row[field] = e.target.value;
    refreshRows();
  });

  tagInput.addEventListener('input', () => {
    draft.tag = tagInput.value;
  });

  addBtn.addEventListener('click', async () => {
    const tags = tagInput.value;
    const ticked = draft.rows.filter(r => r.ticked);
    const skipped = draft.rows.length - ticked.length;
    // Blocks a double tap from adding the list twice.
    addBtn.disabled = true;
    saveError.hidden = true;
    try {
      await addWords(ticked.map(({ tr, en }) => ({ tr, en, tags })));
    } catch {
      saveError.textContent = 'The words could not be saved. Nothing was added — try again.';
      saveError.hidden = false;
      addBtn.disabled = false;
      return;
    }
    draft = emptyDraft();
    onSaved(`Added ${plural(ticked.length, 'word')}${skipped ? ` · ${skipped} skipped` : ''}`);
  });

  tagInput.value = draft.tag ?? `class-${todayString()}`;
  textInput.value = draft.text;
  // A kept draft is read again, because the words already saved may differ.
  setText(draft.text);
}
