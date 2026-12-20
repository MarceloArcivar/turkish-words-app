import {
  addWord,
  updateWord,
  softDeleteWord,
  listWords,
  listCards,
  getMeta,
  setMetaValue,
  exportBackupRows,
  findWordByTr,
  importNewWord,
  overwriteWordWithImportRow,
  deleteAllData
} from '../db.js';
import { normalise } from '../matcher.js';
import { LEVEL_NEW, LEVEL_MASTERED } from '../scheduler.js';
import { firstAlt, escapeHtml, groupCardsByWord } from './format.js';
import { wordsToCsv, csvToRows, parseImportRow } from '../backup.js';

const STALE_BACKUP_DAYS = 14;
const PAGE_SIZE = 50;

function miniLevelHtml(card) {
  if (!card || card.level >= LEVEL_MASTERED) {
    return '<span class="word-level-mark" title="Mastered">&#10003;</span>';
  }
  const filled = Math.max(0, Math.min(5, card.level));
  return `
    <span class="word-level-box" title="Level ${card.level}">
      ${Array.from({ length: 5 }, (_, i) => `<span class="word-level-dot${i < filled ? ' filled' : ''}"></span>`).join('')}
    </span>
  `;
}

function formatDueDate(dateStr) {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short' });
}

function directionLabel(card) {
  if (!card) return 'Not started';
  if (card.level >= LEVEL_MASTERED) return 'Mastered';
  if (!card.due_at) return `Level ${card.level}`;
  return `Level ${card.level} &middot; due ${formatDueDate(card.due_at)}`;
}

// Set by requestEditWord() just before navigating to #/add, read once by
// renderAddWordPage on the way in — the router only passes a root element,
// not params, so this is the hand-off between the word list and the page.
let pendingEditWord = null;

export function requestEditWord(word) {
  pendingEditWord = word;
  location.hash = '#/add';
}

// A full-page route (like Session/Practice), not an inline panel — the
// header's + button navigates here, and Save/Cancel are the only way back
// to #/today. One word (or edit) per visit, not a bulk-entry queue.
export async function renderAddWordPage(root) {
  const editingWord = pendingEditWord;
  pendingEditWord = null;

  root.innerHTML = `
    <div class="screen add-word-screen">
      <div class="add-word-top">
        <button type="button" class="icon-close" id="add-word-close" aria-label="Cancel">&times;</button>
        <h1 class="screen-title">${editingWord ? 'Edit word' : 'Add a new word'}</h1>
      </div>
      ${editingWord ? '' : '<button type="button" class="action-row action-row-arrow add-word-paste" id="add-word-paste">Paste a list</button>'}
      <form id="word-form" class="word-form" novalidate>
        <label class="field">
          <span class="field-label">Turkish</span>
          <input id="f-tr" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required>
          <span class="field-hint">Separate accepted alternatives with | — the first is canonical</span>
        </label>
        <label class="field">
          <span class="field-label">English</span>
          <input id="f-en" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required>
          <span class="field-hint">Separate accepted alternatives with | — the first is canonical</span>
        </label>
        <label class="field">
          <span class="field-label">Example (optional)</span>
          <input id="f-example" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>
        <label class="field">
          <span class="field-label">Tags (optional)</span>
          <input id="f-tags" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <span class="field-hint">Comma-separated</span>
        </label>
        <div class="form-actions">
          <button type="submit" class="btn-primary" id="f-save">${editingWord ? 'Save changes' : 'Save'}</button>
          <button type="button" class="btn-quiet" id="f-cancel">Cancel</button>
        </div>
      </form>
    </div>
  `;

  const form = root.querySelector('#word-form');
  const trInput = root.querySelector('#f-tr');
  const enInput = root.querySelector('#f-en');
  const exampleInput = root.querySelector('#f-example');
  const tagsInput = root.querySelector('#f-tags');

  if (editingWord) {
    trInput.value = editingWord.tr;
    enInput.value = editingWord.en;
    exampleInput.value = editingWord.example || '';
    tagsInput.value = editingWord.tags || '';
  }

  function goBack() {
    location.hash = '#/today';
  }

  root.querySelector('#add-word-close').addEventListener('click', goBack);
  root.querySelector('#f-cancel').addEventListener('click', goBack);
  root.querySelector('#add-word-paste')?.addEventListener('click', () => {
    location.hash = '#/paste';
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const tr = trInput.value.trim();
    const en = enInput.value.trim();
    const example = exampleInput.value.trim();
    const tags = tagsInput.value.trim();
    if (!tr || !en) return;

    const words = await listWords();
    const trKey = normalise(firstAlt(tr));
    const duplicate = words.find(w => w.id !== editingWord?.id && normalise(firstAlt(w.tr)) === trKey);
    if (duplicate && !confirm(`${firstAlt(tr)} already exists. Save anyway?`)) return;

    if (editingWord) {
      await updateWord(editingWord.id, { tr, en, example, tags });
    } else {
      await addWord({ tr, en, example, tags });
    }
    goBack();
  });

  trInput.focus();
}

// Search, then the list. Rows expand in place — the page position is the
// user's context, and navigating to a detail route would lose it.
export async function renderWordList(root, { onEditRequest } = {}) {
  root.innerHTML = `
    <div class="screen">
      <details id="words-details" class="disclosure">
        <summary id="words-summary" class="action-row action-row-arrow">Words</summary>
        <div class="disclosure-body">
          <input id="word-search" class="search-input" type="search" placeholder="Search words" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <div id="active-filter"></div>
          <ul id="word-list" class="word-list"></ul>
        </div>
      </details>
    </div>
  `;

  const details = root.querySelector('#words-details');
  const summary = root.querySelector('#words-summary');
  const list = root.querySelector('#word-list');
  const searchInput = root.querySelector('#word-search');
  const activeFilterEl = root.querySelector('#active-filter');

  // Matches the @media (min-width: 860px) breakpoint in css/app.css, where
  // Words becomes a tall right-hand column next to Progress+Data — leaving
  // it collapsed there would just be an empty column under one button.
  if (window.matchMedia('(min-width: 860px)').matches) {
    details.open = true;
  }

  let allWords = [];
  let cardsByWord = new Map();
  let filter = null; // { type: 'level', level } | { type: 'mastered' } | { type: 'struggling' } | null
  let expandedId = null;
  let showAll = false;

  function wordLevel(word) {
    const card = (cardsByWord.get(word.id) || {}).tr_to_en;
    return card ? card.level : LEVEL_NEW;
  }

  // Diacritic-insensitive on either field, via the matcher's own normalise()
  // — so searching "gormek" finds "görmek" (design-spec.md §7).
  function matchesQuery(word, query) {
    if (!query) return true;
    return normalise(word.tr).includes(query) || normalise(word.en).includes(query);
  }

  function matchesFilter(word) {
    if (!filter) return true;
    const cards = cardsByWord.get(word.id) || {};
    if (filter.type === 'level') return wordLevel(word) === filter.level;
    if (filter.type === 'mastered') return [cards.tr_to_en, cards.en_to_tr].some(c => c && c.level >= LEVEL_MASTERED);
    if (filter.type === 'struggling') {
      return [cards.tr_to_en, cards.en_to_tr].some(c => c && (c.wrong_count || 0) >= 3 && c.level <= 2);
    }
    return true;
  }

  function filterLabel() {
    if (!filter) return '';
    if (filter.type === 'level') return `Level ${filter.level}`;
    if (filter.type === 'mastered') return 'Mastered';
    return 'Struggling';
  }

  function renderActiveFilter() {
    if (!filter) {
      activeFilterEl.innerHTML = '';
      return;
    }
    activeFilterEl.innerHTML = `<button type="button" class="filter-chip" id="clear-filter">${filterLabel()} &times;</button>`;
    root.querySelector('#clear-filter').addEventListener('click', () => {
      filter = null;
      showAll = false;
      renderActiveFilter();
      renderList();
    });
  }

  function renderRow(w) {
    const wordCards = cardsByWord.get(w.id) || {};
    const row = `
      <li>
        <button type="button" class="word-row" data-action="toggle" data-id="${w.id}">
          <div class="word-row-text">
            <span class="word-tr">${escapeHtml(firstAlt(w.tr))}</span>
            <span class="word-en">${escapeHtml(firstAlt(w.en))}</span>
          </div>
          <div class="word-row-levels">
            ${miniLevelHtml(wordCards.tr_to_en)}
            ${miniLevelHtml(wordCards.en_to_tr)}
          </div>
        </button>
      </li>`;
    if (expandedId !== w.id) return row;

    const correct = (wordCards.tr_to_en?.correct_count || 0) + (wordCards.en_to_tr?.correct_count || 0);
    const wrong = (wordCards.tr_to_en?.wrong_count || 0) + (wordCards.en_to_tr?.wrong_count || 0);
    const example = firstAlt(w.example);
    return `${row}
      <li class="word-detail" data-id="${w.id}">
        ${example ? `<p class="word-detail-example">&ldquo;${escapeHtml(example)}&rdquo;</p>` : ''}
        <div class="word-detail-row"><span>TR &rarr; EN</span><span>${directionLabel(wordCards.tr_to_en)}</span></div>
        <div class="word-detail-row"><span>EN &rarr; TR</span><span>${directionLabel(wordCards.en_to_tr)}</span></div>
        <div class="word-detail-row"><span>Answered</span><span>${correct} right &middot; ${wrong} wrong</span></div>
        <div class="word-detail-actions">
          <button type="button" class="link-btn" data-action="edit" data-id="${w.id}">Edit</button>
          <button type="button" class="link-btn link-btn-danger" data-action="delete" data-id="${w.id}">Delete</button>
        </div>
      </li>`;
  }

  function renderList() {
    const query = normalise(searchInput.value);
    const filtered = allWords.filter(w => matchesQuery(w, query) && matchesFilter(w));
    const visible = showAll ? filtered : filtered.slice(0, PAGE_SIZE);

    const rowsHtml = visible.map(renderRow).join('');
    const emptyHtml = `<li class="word-list-empty">${query || filter ? 'No matches.' : 'No words yet.'}</li>`;
    const showAllHtml =
      !showAll && filtered.length > PAGE_SIZE
        ? `<li class="word-list-more"><button type="button" id="show-all-words" class="link-btn">Show all ${filtered.length}</button></li>`
        : '';

    list.innerHTML = (rowsHtml || emptyHtml) + showAllHtml;

    const showAllBtn = root.querySelector('#show-all-words');
    if (showAllBtn) showAllBtn.addEventListener('click', () => { showAll = true; renderList(); });
  }

  async function loadWords() {
    const [words, cards] = await Promise.all([listWords(), listCards()]);
    allWords = words;
    cardsByWord = groupCardsByWord(cards);
    summary.textContent = `Words (${allWords.length})`;
    renderList();
  }

  searchInput.addEventListener('input', () => {
    showAll = false;
    renderList();
  });

  list.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;

    if (btn.dataset.action === 'toggle') {
      expandedId = expandedId === id ? null : id;
      renderList();
      return;
    }

    if (btn.dataset.action === 'edit') {
      const word = allWords.find(w => w.id === id);
      if (!word || !onEditRequest) return;
      expandedId = null;
      renderList();
      onEditRequest(word);
      return;
    }

    if (btn.dataset.action === 'delete') {
      const word = allWords.find(w => w.id === id);
      if (!word) return;
      if (!confirm(`Delete ${firstAlt(word.tr)}?`)) return;
      await softDeleteWord(id);
      if (expandedId === id) expandedId = null;
      await loadWords();
    }
  });

  await loadWords();

  return {
    async reload() {
      await loadWords();
    },
    setFilter(f) {
      filter = f;
      showAll = false;
      details.open = true;
      renderActiveFilter();
      renderList();
      root.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  };
}

// A quiet section at the bottom: export, import, erase — in increasing
// order of danger. No cloud copy exists (CLAUDE.md — single device, no
// server), so this CSV is the only backup there is, and erasing is
// permanent everywhere it applies, i.e. here.
export async function renderDataPanel(root, { onDataChanged } = {}) {
  root.innerHTML = `
    <div class="screen data-screen">
      <h2 class="screen-title-sm">Data</h2>

      <button type="button" class="data-action" id="backup-export">Export CSV</button>
      <p id="backup-hint" class="field-hint"></p>

      <label class="data-action data-file-label">
        Import CSV
        <input type="file" id="backup-file" accept=".csv,text/csv" class="file-input-visually-hidden">
      </label>
      <div id="import-panel" class="inline-panel" hidden>
        <p id="import-status" class="field-hint"></p>
        <label id="restore-progress-row" class="cbx-row" hidden>
          <input type="checkbox" id="restore-progress">
          <span>Level columns found. Restore progress?</span>
        </label>
        <div class="form-actions">
          <button type="button" class="btn-primary" id="import-confirm">Import</button>
          <button type="button" class="btn-quiet" id="import-cancel">Cancel</button>
        </div>
      </div>

      <button type="button" class="data-action data-danger" id="erase-toggle">Erase everything</button>
      <div id="erase-panel" class="danger-panel" hidden>
        <p>This deletes every word and all progress on this device. This cannot be undone.</p>
        <button type="button" class="btn-quiet" id="erase-export">Export a backup first</button>
        <label class="field">
          <span class="field-label">Type DELETE to confirm</span>
          <input id="erase-confirm-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>
        <div class="form-actions">
          <button type="button" class="btn-danger" id="erase-confirm" disabled>Erase everything</button>
          <button type="button" class="btn-quiet" id="erase-cancel">Cancel</button>
        </div>
      </div>
    </div>
  `;

  const exportBtn = root.querySelector('#backup-export');
  const backupHint = root.querySelector('#backup-hint');
  const fileInput = root.querySelector('#backup-file');
  const importPanel = root.querySelector('#import-panel');
  const importStatus = root.querySelector('#import-status');
  const restoreRow = root.querySelector('#restore-progress-row');
  const restoreCheckbox = root.querySelector('#restore-progress');
  const importConfirmBtn = root.querySelector('#import-confirm');
  const importCancelBtn = root.querySelector('#import-cancel');

  const eraseToggleBtn = root.querySelector('#erase-toggle');
  const erasePanel = root.querySelector('#erase-panel');
  const eraseExportBtn = root.querySelector('#erase-export');
  const eraseInput = root.querySelector('#erase-confirm-input');
  const eraseConfirmBtn = root.querySelector('#erase-confirm');
  const eraseCancelBtn = root.querySelector('#erase-cancel');

  async function refreshBackupHint() {
    const meta = await getMeta();
    const lastBackupAt = meta.last_backup_at;
    if (!lastBackupAt) {
      backupHint.textContent = "You haven't backed up yet — words only live on this device.";
      backupHint.classList.add('warning-text');
      return;
    }
    const days = Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86400000);
    const stale = days >= STALE_BACKUP_DAYS;
    backupHint.textContent =
      days === 0
        ? 'Backed up today.'
        : `Last backup: ${days} day${days === 1 ? '' : 's'} ago.${stale ? ' Worth downloading a fresh one.' : ''}`;
    backupHint.classList.toggle('warning-text', stale);
  }

  async function exportCsv() {
    const rows = await exportBackupRows();
    const csv = wordsToCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `turkish-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    await setMetaValue('last_backup_at', new Date().toISOString());
    await refreshBackupHint();
  }

  exportBtn.addEventListener('click', exportCsv);
  eraseExportBtn.addEventListener('click', exportCsv);

  let pendingValid = []; // [{ line, row, existing }]
  let pendingMalformed = []; // [line, ...]

  function updateImportConfirmState() {
    const restore = restoreCheckbox.checked;
    const newCount = pendingValid.filter(p => !p.existing).length;
    const dupCount = pendingValid.filter(p => p.existing).length;
    const total = restore ? newCount + dupCount : newCount;
    importConfirmBtn.textContent = `Import ${total} word${total === 1 ? '' : 's'}`;
    importConfirmBtn.disabled = total === 0;
  }

  restoreCheckbox.addEventListener('change', updateImportConfirmState);

  function closeImportPanel() {
    importPanel.hidden = true;
    pendingValid = [];
    pendingMalformed = [];
    fileInput.value = '';
  }

  importCancelBtn.addEventListener('click', closeImportPanel);

  // Never import silently — everything below is preview only until Import
  // is tapped. Matching is on normalised Turkish (findWordByTr).
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;

    const text = await file.text();
    const parsedRows = csvToRows(text);
    pendingValid = [];
    pendingMalformed = [];

    for (const { line, row } of parsedRows) {
      const parsed = parseImportRow(row);
      if (!parsed.tr || !parsed.en) {
        pendingMalformed.push(line);
        continue;
      }
      const existing = await findWordByTr(parsed.tr);
      pendingValid.push({ line, row: parsed, existing });
    }

    importPanel.hidden = false;
    const newCount = pendingValid.filter(p => !p.existing).length;
    const dupCount = pendingValid.filter(p => p.existing).length;
    const hasLevelColumns = pendingValid.some(p => p.row.levelTrToEn !== null || p.row.levelEnToTr !== null);

    const lines = [`Found ${parsedRows.length} row${parsedRows.length === 1 ? '' : 's'}.`, `${newCount} new word${newCount === 1 ? '' : 's'}.`];
    if (dupCount) lines.push(`${dupCount} already exist${dupCount === 1 ? 's' : ''} — will be skipped.`);
    if (pendingMalformed.length) {
      lines.push(
        `${pendingMalformed.length} row${pendingMalformed.length === 1 ? '' : 's'} malformed — line${pendingMalformed.length === 1 ? '' : 's'} ${pendingMalformed.join(', ')}.`
      );
    }
    importStatus.innerHTML = lines.map(escapeHtml).join('<br>');

    restoreRow.hidden = !hasLevelColumns;
    restoreCheckbox.checked = false;
    updateImportConfirmState();
  });

  // The checkbox is off by default: the normal case is adding vocabulary,
  // where imported levels would be wrong for a fresh study rotation. On,
  // it's the restore path, which also overwrites the existing matches.
  importConfirmBtn.addEventListener('click', async () => {
    const restore = restoreCheckbox.checked;
    for (const p of pendingValid) {
      if (p.existing) {
        if (restore) await overwriteWordWithImportRow(p.existing.id, p.row);
        continue;
      }
      await importNewWord(restore ? p.row : { tr: p.row.tr, en: p.row.en, example: p.row.example, tags: p.row.tags });
    }
    closeImportPanel();
    if (onDataChanged) await onDataChanged();
  });

  // Erasing is a tombstone-free full wipe (deleteAllData, db.js) — there's
  // no other device for a soft delete to protect against here, so a typed
  // confirmation is the only safeguard against a mis-tap at the bottom of
  // a long scroll.
  eraseToggleBtn.addEventListener('click', () => {
    erasePanel.hidden = !erasePanel.hidden;
    eraseInput.value = '';
    eraseConfirmBtn.disabled = true;
  });

  eraseCancelBtn.addEventListener('click', () => {
    erasePanel.hidden = true;
  });

  eraseInput.addEventListener('input', () => {
    eraseConfirmBtn.disabled = eraseInput.value !== 'DELETE';
  });

  eraseConfirmBtn.addEventListener('click', async () => {
    await deleteAllData();
    erasePanel.hidden = true;
    await refreshBackupHint();
    if (onDataChanged) await onDataChanged();
  });

  await refreshBackupHint();
}
