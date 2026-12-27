import { addWord, listWords, updateWord } from '../db.js';
import { normalise } from '../matcher.js';
import { firstAlt } from './format.js';
import { renderPastePane } from './paste.js';
import { openSheet } from './sheet.js';

const FIELDS = ['tr', 'en', 'example', 'tags'];

function fieldHtml(id, label, hint = '') {
  return `
    <label class="field">
      <span class="field-label">${label}</span>
      <input id="f-${id}" type="text" ${id === 'tr' ? 'lang="tr"' : ''} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
      ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    </label>`;
}

// The edit form. onInput hears every change; onSave receives the
// trimmed values and does the writing.
function renderWordForm(root, { values, saveLabel, ignoreId, onInput, onSave }) {
  root.innerHTML = `
    <form class="sheet-pane" novalidate>
      <div class="sheet-scroll">
        ${fieldHtml('tr', 'Turkish')}
        ${fieldHtml('en', 'English', 'More than one accepted answer? Separate them with | and put the main one first.')}
        ${fieldHtml('example', 'Example (optional)')}
        ${fieldHtml('tags', 'Tags (optional)', 'Separate tags with commas.')}
      </div>
      <div class="sheet-foot">
        <p class="field-hint warning-text" data-error role="alert" hidden></p>
        <button type="submit" class="btn-main">${saveLabel}</button>
      </div>
    </form>`;

  const form = root.querySelector('form');
  const saveBtn = root.querySelector('.btn-main');
  const error = root.querySelector('[data-error]');
  const inputs = Object.fromEntries(FIELDS.map(f => [f, root.querySelector(`#f-${f}`)]));
  FIELDS.forEach(f => {
    inputs[f].value = values[f] || '';
  });

  function currentValues() {
    return Object.fromEntries(FIELDS.map(f => [f, inputs[f].value]));
  }

  function refresh() {
    saveBtn.disabled = !inputs.tr.value.trim() || !inputs.en.value.trim();
  }

  form.addEventListener('input', () => {
    refresh();
    onInput(currentValues());
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (saveBtn.disabled) return;
    // Blocks a double tap from saving the word twice.
    saveBtn.disabled = true;
    error.hidden = true;
    try {
      const entry = Object.fromEntries(FIELDS.map(f => [f, inputs[f].value.trim()]));
      const key = normalise(firstAlt(entry.tr));
      const duplicate = (await listWords()).find(w => w.id !== ignoreId && normalise(firstAlt(w.tr)) === key);
      if (duplicate && !confirm(`${firstAlt(entry.tr)} already exists. Save anyway?`)) {
        refresh();
        return;
      }
      await onSave(entry);
    } catch {
      error.textContent = 'The word could not be saved. Try again.';
      error.hidden = false;
      refresh();
    }
  });

  refresh();
}

// How long "Added kedi" stays before the line clears for the next word.
const STATUS_MS = 2500;

// A swipe or a tap on the background closes the sheet too easily to cost
// anyone their typing, so an unsaved word waits here for the next opening.
let quickDraft = { tr: '', en: '' };

async function wordKeys() {
  return new Set((await listWords()).map(w => normalise(firstAlt(w.tr))));
}

/**
 * The "+" on Today: Turkish and English only, and it stays open for the next
 * word. Must be called inside the tap: iOS raises the keyboard only for a
 * focus() that happens in the tap itself, not after an await or animation.
 * @param onClose receives how many words were added while it was open
 */
export function openNewWordSheet({ onClose }) {
  let added = 0;
  const { content } = openSheet({ title: 'New word', onClose: () => onClose(added) });
  content.innerHTML = `
    <div class="sheet-body">
      <form class="sheet-pane" novalidate>
        <div class="sheet-scroll">
          <label class="field">
            <span class="field-label">Turkish</span>
            <input id="f-tr" type="text" lang="tr" enterkeyhint="next" autofocus autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          </label>
          <label class="field">
            <span class="field-label">English</span>
            <input id="f-en" type="text" enterkeyhint="done" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
            <span class="field-hint">More than one accepted answer? Separate them with | and put the main one first.</span>
          </label>
        </div>
        <div class="sheet-foot">
          <p class="quick-status" data-status role="status"></p>
          <button type="submit" class="btn-main">Add word</button>
        </div>
      </form>
    </div>`;

  const form = content.querySelector('form');
  const saveBtn = content.querySelector('.btn-main');
  const status = content.querySelector('[data-status]');
  const tr = content.querySelector('#f-tr');
  const en = content.querySelector('#f-en');
  tr.value = quickDraft.tr;
  en.value = quickDraft.en;
  tr.focus();

  // Loaded once, so the duplicate check needs no wait between two words.
  const keysReady = wordKeys();
  let statusTimer = 0;

  function say(message, warning = false) {
    clearTimeout(statusTimer);
    status.textContent = message;
    status.classList.toggle('warning-text', warning);
    if (!warning) statusTimer = setTimeout(() => { status.textContent = ''; }, STATUS_MS);
  }

  function refresh() {
    saveBtn.disabled = !tr.value.trim() || !en.value.trim();
    quickDraft = { tr: tr.value, en: en.value };
  }

  async function save() {
    const entry = { tr: tr.value.trim(), en: en.value.trim() };
    // Every focus here happens before the first await, still inside the tap
    // or keypress, so the keyboard never drops between words.
    if (!entry.tr) return tr.focus();
    if (!entry.en) return en.focus();
    tr.focus();

    const keys = await keysReady;
    const key = normalise(firstAlt(entry.tr));
    if (keys.has(key)) {
      say(`${firstAlt(entry.tr)} is already in your words`, true);
      tr.select();
      return;
    }
    // Claimed before the write, so a double tap cannot add it twice.
    keys.add(key);
    tr.value = '';
    en.value = '';
    refresh();
    try {
      await addWord(entry);
      added += 1;
      say(`Added ${firstAlt(entry.tr)}`);
    } catch {
      keys.delete(key);
      if (!tr.value && !en.value) {
        tr.value = entry.tr;
        en.value = entry.en;
        refresh();
      }
      say('The word could not be saved. Try again.', true);
    }
  }

  form.addEventListener('input', refresh);
  form.addEventListener('submit', e => {
    e.preventDefault();
    save();
  });
  // Handled here rather than by submitting the form: with a field empty the
  // button is disabled, and a disabled button blocks Return altogether.
  tr.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    en.focus();
  });
  en.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    save();
  });
  refresh();
}

// The Class list tab: straight into the paste loader. onSaved receives the
// line to show on the tab.
export async function openClassListSheet({ onSaved }) {
  const { content, close } = openSheet({ title: 'Class list' });
  content.innerHTML = '<div class="sheet-body"></div>';
  await renderPastePane(content.firstElementChild, {
    onSaved: message => {
      close();
      onSaved(message);
    }
  });
}

export function openEditSheet(word, { onSaved }) {
  let changed = false;
  const { content, close } = openSheet({
    title: 'Edit word',
    canClose: () => !changed || confirm(`Discard your changes to ${firstAlt(word.tr)}?`)
  });
  content.innerHTML = '<div class="sheet-body"></div>';
  renderWordForm(content.firstElementChild, {
    values: word,
    saveLabel: 'Save changes',
    ignoreId: word.id,
    onInput: values => {
      changed = FIELDS.some(f => values[f] !== (word[f] || ''));
    },
    onSave: async entry => {
      await updateWord(word.id, entry);
      close();
      onSaved();
    }
  });
}
