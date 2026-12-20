import { addWords, listWords } from '../db.js';
import { parseList } from '../listparser.js';
import { normalise } from '../matcher.js';
import { todayString } from '../scheduler.js';
import { firstAlt, escapeHtml } from './format.js';

// Set on save, read once by renderHome — the router passes no params, so
// this is the hand-off between the two pages (as requestEditWord does).
let pendingMessage = '';

export function takePasteMessage() {
  const message = pendingMessage;
  pendingMessage = '';
  return message;
}

function plural(n, noun) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function trKey(tr) {
  return normalise(firstAlt(tr));
}

function rowHtml(row, i) {
  const attrs = 'type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
  return `
    <li class="paste-row" data-index="${i}">
      <label class="paste-tick"><input type="checkbox" data-field="ticked" aria-label="Add pair ${i + 1}"></label>
      <input ${attrs} class="paste-input" data-field="tr" lang="tr" aria-label="Turkish, pair ${i + 1}" value="${escapeHtml(row.tr)}">
      <input ${attrs} class="paste-input" data-field="en" lang="en" aria-label="English, pair ${i + 1}" value="${escapeHtml(row.en)}">
      <button type="button" class="paste-swap" data-action="swap" aria-label="Swap pair ${i + 1}">&#8646;</button>
      <p class="paste-note" data-note hidden></p>
    </li>`;
}

// A full-page route like #/add. Two steps on one page: paste, then check.
// Nothing is written until "Add N words".
export async function renderPastePage(root) {
  const existingWords = await listWords();
  const existingKeys = new Set(existingWords.map(w => trKey(w.tr)).filter(Boolean));

  root.innerHTML = `
    <div class="screen paste-screen">
      <div class="add-word-top">
        <button type="button" class="icon-close" id="paste-close" aria-label="Cancel">&times;</button>
        <h1 class="screen-title">Paste a list</h1>
      </div>

      <div id="paste-step" class="word-form">
        <label class="field">
          <span class="field-label">Word list</span>
          <textarea id="paste-text" rows="12" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="güzel : beautiful"></textarea>
          <span class="field-hint">One pair per line, in either order. You check everything before it is added.</span>
        </label>
        <p id="paste-error" class="field-hint warning-text" role="alert" hidden></p>
        <div class="form-actions">
          <button type="button" class="btn-primary" id="paste-preview">Preview</button>
          <button type="button" class="btn-quiet" id="paste-clipboard" hidden>Paste from clipboard</button>
        </div>
      </div>

      <div id="check-step" class="word-form" hidden>
        <div class="paste-toolbar">
          <button type="button" class="link-btn" id="paste-back">&lsaquo; Edit text</button>
          <button type="button" class="link-btn" id="paste-swap-all">&#8646; Swap all</button>
        </div>
        <div id="paste-pairs">
          <div class="paste-row paste-head" aria-hidden="true"><span></span><span>Turkish</span><span>English</span><span></span></div>
          <ul id="paste-rows" class="paste-rows"></ul>
          <p class="field-hint">Separate accepted alternatives with | — the first is canonical</p>
        </div>
        <p id="paste-none" class="field-hint" hidden>No word pairs found.</p>
        <div id="paste-unreadable"></div>
        <label class="field">
          <span class="field-label">Tag for every word</span>
          <input id="paste-tag" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>
        <p id="save-error" class="field-hint warning-text" role="alert" hidden></p>
        <div class="form-actions">
          <button type="button" class="btn-primary" id="paste-add"></button>
          <button type="button" class="btn-quiet" id="paste-cancel">Cancel</button>
        </div>
      </div>
    </div>
  `;

  const pasteStep = root.querySelector('#paste-step');
  const checkStep = root.querySelector('#check-step');
  const textInput = root.querySelector('#paste-text');
  const pasteError = root.querySelector('#paste-error');
  const clipboardBtn = root.querySelector('#paste-clipboard');
  const rowList = root.querySelector('#paste-rows');
  const unreadableEl = root.querySelector('#paste-unreadable');
  const tagInput = root.querySelector('#paste-tag');
  const saveError = root.querySelector('#save-error');
  const addBtn = root.querySelector('#paste-add');

  // `choice` is null until the checkbox is tapped, so the default tick can
  // keep following the row as its Turkish side is edited or swapped.
  let rows = []; // [{ tr, en, choice, ticked }]
  let parsedText = null;

  tagInput.value = `class-${todayString()}`;

  function refreshRows() {
    const seen = new Set();
    rows.forEach((row, i) => {
      const key = trKey(row.tr);
      const complete = Boolean(key && normalise(row.en));
      let note = '';
      if (!complete) note = 'needs both sides';
      else if (existingKeys.has(key)) note = 'already in your list';
      else if (seen.has(key)) note = 'repeated in this list';
      if (complete) seen.add(key);
      row.ticked = complete && (row.choice ?? !note);

      const el = rowList.children[i];
      const checkbox = el.querySelector('[data-field="ticked"]');
      checkbox.checked = row.ticked;
      checkbox.disabled = !complete;
      const noteEl = el.querySelector('[data-note]');
      noteEl.textContent = note;
      noteEl.hidden = !note;
      el.classList.toggle('paste-row-off', !row.ticked);
    });

    const count = rows.filter(r => r.ticked).length;
    addBtn.textContent = `Add ${plural(count, 'word')}`;
    addBtn.disabled = count === 0;
  }

  function swapRow(i) {
    const row = rows[i];
    [row.tr, row.en] = [row.en, row.tr];
    rowList.children[i].querySelector('[data-field="tr"]').value = row.tr;
    rowList.children[i].querySelector('[data-field="en"]').value = row.en;
  }

  function showPreview() {
    const text = textInput.value;
    pasteError.hidden = true;
    if (!text.trim()) {
      pasteError.textContent = 'Paste a list first.';
      pasteError.hidden = false;
      textInput.focus();
      return;
    }

    // Going back to look at the text must not throw away edited rows.
    if (text !== parsedText) {
      const { pairs, unreadable } = parseList(text, existingWords);
      parsedText = text;
      rows = pairs.map(({ tr, en }) => ({ tr, en, choice: null, ticked: false }));
      rowList.innerHTML = rows.map(rowHtml).join('');
      unreadableEl.innerHTML = unreadable.length
        ? `<p class="field-label">${plural(unreadable.length, 'line')} not read as a pair</p>
           <ul class="paste-unreadable-list">${unreadable.map(u => `<li>${escapeHtml(u.text)}</li>`).join('')}</ul>`
        : '';
      root.querySelector('#paste-pairs').hidden = rows.length === 0;
      root.querySelector('#paste-swap-all').hidden = rows.length === 0;
      root.querySelector('#paste-none').hidden = rows.length > 0;
      refreshRows();
    }

    pasteStep.hidden = true;
    checkStep.hidden = false;
    window.scrollTo(0, 0);
  }

  function goBack() {
    location.hash = '#/today';
  }

  root.querySelector('#paste-close').addEventListener('click', goBack);
  root.querySelector('#paste-cancel').addEventListener('click', goBack);
  root.querySelector('#paste-preview').addEventListener('click', showPreview);

  root.querySelector('#paste-back').addEventListener('click', () => {
    checkStep.hidden = true;
    pasteStep.hidden = false;
  });

  if (navigator.clipboard?.readText) {
    clipboardBtn.hidden = false;
    clipboardBtn.addEventListener('click', async () => {
      pasteError.hidden = true;
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) throw new Error('empty clipboard');
        textInput.value = text;
      } catch {
        // Also the path when the iPad's own paste prompt is dismissed.
        pasteError.textContent = 'Nothing was pasted. You can paste into the box instead.';
        pasteError.hidden = false;
      }
    });
  }

  root.querySelector('#paste-swap-all').addEventListener('click', () => {
    rows.forEach((_, i) => swapRow(i));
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
    const row = rows[Number(e.target.closest('.paste-row').dataset.index)];
    if (field === 'ticked') row.choice = e.target.checked;
    else row[field] = e.target.value;
    refreshRows();
  });

  addBtn.addEventListener('click', async () => {
    const tags = tagInput.value;
    const ticked = rows.filter(r => r.ticked);
    const skipped = rows.length - ticked.length;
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
    pendingMessage = `Added ${plural(ticked.length, 'word')}${skipped ? ` · ${skipped} skipped` : ''}`;
    goBack();
  });

  textInput.focus();
}
