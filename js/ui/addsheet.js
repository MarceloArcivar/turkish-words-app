import { addWord, listWords, updateWord } from '../db.js';
import { normalise } from '../matcher.js';
import { firstAlt, escapeHtml } from './format.js';
import { renderPastePane } from './paste.js';
import { openSheet } from './sheet.js';

const FIELDS = ['tr', 'en', 'example', 'tags'];
const EMPTY_WORD = { tr: '', en: '', example: '', tags: '' };

// A swipe or a tap on the background closes the sheet too easily to cost
// anyone their typing, so an unsaved word waits here for the next opening.
let wordDraft = { ...EMPTY_WORD };

function fieldHtml(id, label, hint = '') {
  return `
    <label class="field">
      <span class="field-label">${label}</span>
      <input id="f-${id}" type="text" ${id === 'tr' ? 'lang="tr"' : ''} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
      ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    </label>`;
}

// The add and the edit form. onInput hears every change; onSave receives the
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

// mode: 'paste' or 'word'. onSaved receives the line to show on the tab.
export async function openAddSheet({ mode = 'paste', onSaved }) {
  const { content, close } = openSheet({ title: 'Add words' });

  function saved(message) {
    close();
    onSaved(message);
  }

  content.innerHTML = `
    <div class="segments" role="group" aria-label="How to add">
      <button type="button" class="segment" data-mode="paste">Paste a list</button>
      <button type="button" class="segment" data-mode="word">One word</button>
    </div>
    <div class="sheet-body" data-pane="paste"></div>
    <div class="sheet-body" data-pane="word"></div>`;

  // Both panes stay in place and only one shows, so switching loses nothing.
  function show(next) {
    content.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === next)));
    content.querySelectorAll('[data-pane]').forEach(p => {
      p.hidden = p.dataset.pane !== next;
    });
  }
  content.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => show(b.dataset.mode)));
  show(mode);

  renderWordForm(content.querySelector('[data-pane="word"]'), {
    values: wordDraft,
    saveLabel: 'Add word',
    onInput: values => {
      wordDraft = values;
    },
    onSave: async entry => {
      await addWord(entry);
      wordDraft = { ...EMPTY_WORD };
      saved(`Added ${escapeHtml(firstAlt(entry.tr))}`);
    }
  });
  await renderPastePane(content.querySelector('[data-pane="paste"]'), { onSaved: saved });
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
