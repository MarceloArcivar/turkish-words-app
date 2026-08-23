import {
  addWord,
  updateWord,
  softDeleteWord,
  listWords,
  listCards,
  getWord,
  getMeta,
  setMetaValue,
  exportBackupRows,
  findWordByTr,
  importNewWord,
  overwriteWordWithImportRow,
  deleteAllData
} from '../db.js';
import { normalise } from '../matcher.js';
import { LEVEL_NEW, LEVEL_MASTERED, LEVEL_RETIRED } from '../scheduler.js';
import { firstAlt, escapeHtml } from './format.js';
import { wordsToCsv, csvToRows, parseImportRow } from '../backup.js';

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

export async function renderAddEdit(root) {
  root.innerHTML = `
    <div class="screen">
      <h2 class="screen-title-sm">Words</h2>

      <details id="add-edit-details" class="disclosure">
        <summary id="add-edit-summary" class="action-row action-row-arrow">Add a new word</summary>
        <div class="disclosure-body">
          <p id="dup-warning" class="warning" hidden></p>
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
              <button type="submit" class="btn-primary" id="f-save">Save</button>
              <button type="button" class="btn-quiet" id="f-cancel" hidden>Cancel edit</button>
              <span id="add-count" class="add-count" hidden></span>
            </div>
          </form>
        </div>
      </details>

      <details id="words-list-details" class="disclosure">
        <summary id="words-list-summary" class="action-row action-row-arrow">See your words &amp; levels</summary>
        <div class="disclosure-body">
          <input id="word-search" class="search-input" type="search" placeholder="Search words" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <div id="level-tabs" class="level-tabs"></div>
          <ul id="word-list" class="word-list"></ul>
        </div>
      </details>

      <h2 class="screen-title-sm">Backup</h2>
      <div class="backup-panel">
        <button type="button" class="action-row action-row-arrow" id="backup-export">Download backup (.csv)</button>
        <label class="action-row action-row-arrow backup-file-label">
          Import from CSV
          <input type="file" id="backup-file" accept=".csv,text/csv" class="file-input-visually-hidden">
        </label>
        <p id="backup-hint" class="field-hint"></p>
        <p id="import-status" class="field-hint" hidden></p>
        <ul id="import-preview" class="import-preview" hidden></ul>
        <button type="button" class="btn-primary" id="import-confirm" hidden>Import</button>
      </div>

      <h2 class="screen-title-sm">Danger zone</h2>
      <div class="backup-panel">
        <button type="button" class="btn-danger" id="delete-all">Delete all data</button>
        <p class="field-hint">Permanently erases every word and all progress on this device. This cannot be undone — download a backup above first if you want to keep a copy.</p>
      </div>
    </div>
  `;

  let editingId = null;

  const form = root.querySelector('#word-form');
  const trInput = root.querySelector('#f-tr');
  const enInput = root.querySelector('#f-en');
  const exampleInput = root.querySelector('#f-example');
  const tagsInput = root.querySelector('#f-tags');
  const dupWarning = root.querySelector('#dup-warning');
  const cancelBtn = root.querySelector('#f-cancel');
  const saveBtn = root.querySelector('#f-save');
  const addEditDetails = root.querySelector('#add-edit-details');
  const addEditSummary = root.querySelector('#add-edit-summary');
  const wordsListDetails = root.querySelector('#words-list-details');
  const wordsListSummary = root.querySelector('#words-list-summary');
  const list = root.querySelector('#word-list');
  const searchInput = root.querySelector('#word-search');
  const levelTabs = root.querySelector('#level-tabs');

  let allWords = [];
  let cardsByWord = new Map();
  let activeLevel = null; // null = "All"; otherwise a Leitner level 0-7
  let expandedId = null;
  let sessionAddedCount = 0;
  const addCountEl = root.querySelector('#add-count');

  // The tab a word belongs to is its tr_to_en card's level — recognition
  // always leads production (canIntroduce, scheduling-engine.md §7), so
  // that's the direction that matches "how far along is this word" here.
  function wordLevel(word) {
    const card = (cardsByWord.get(word.id) || {}).tr_to_en;
    return card ? card.level : LEVEL_NEW;
  }

  function levelTabLabel(level) {
    if (level === LEVEL_NEW) return 'New';
    if (level === LEVEL_MASTERED) return 'Mastered';
    if (level === LEVEL_RETIRED) return 'Retired';
    return String(level);
  }

  function resetForm() {
    editingId = null;
    form.reset();
    dupWarning.hidden = true;
    cancelBtn.hidden = true;
    addEditSummary.textContent = 'Add a new word';
    saveBtn.textContent = 'Save';
  }

  // Matches on either field, diacritic-insensitive — same normalise() the
  // matcher uses, so searching "gormek" finds "görmek" (design-spec.md §7).
  function matchesQuery(word, query) {
    if (!query) return true;
    return normalise(word.tr).includes(query) || normalise(word.en).includes(query);
  }

  function renderLevelTabs() {
    const counts = { all: allWords.length };
    for (let l = LEVEL_NEW; l <= LEVEL_RETIRED; l++) counts[l] = 0;
    allWords.forEach(w => {
      counts[wordLevel(w)]++;
    });

    const tabs = [null, LEVEL_NEW, 1, 2, 3, 4, 5, LEVEL_MASTERED, LEVEL_RETIRED];
    levelTabs.innerHTML = tabs
      .map(level => {
        const count = level === null ? counts.all : counts[level];
        const label = level === null ? 'All' : levelTabLabel(level);
        const active = activeLevel === level;
        return `<button type="button" class="level-tab${active ? ' level-tab-active' : ''}" data-level="${level === null ? '' : level}">${label} (${count})</button>`;
      })
      .join('');
  }

  levelTabs.addEventListener('click', e => {
    const btn = e.target.closest('button[data-level]');
    if (!btn) return;
    activeLevel = btn.dataset.level === '' ? null : Number(btn.dataset.level);
    renderLevelTabs();
    renderList();
  });

  function renderList() {
    const query = normalise(searchInput.value);
    const filtered = allWords.filter(w => matchesQuery(w, query) && (activeLevel === null || wordLevel(w) === activeLevel));

    list.innerHTML =
      filtered
        .map(w => {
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
        })
        .join('') || `<li class="word-list-empty">${query || activeLevel !== null ? 'No matches.' : 'No words yet.'}</li>`;
  }

  async function loadWords() {
    const [words, cards] = await Promise.all([listWords(), listCards()]);
    allWords = words;
    cardsByWord = new Map();
    cards.forEach(c => {
      if (!cardsByWord.has(c.word_id)) cardsByWord.set(c.word_id, {});
      cardsByWord.get(c.word_id)[c.direction] = c;
    });
    wordsListSummary.textContent = `See your words & levels (${allWords.length})`;
    // Nothing to browse yet — open the form instead of an empty accordion,
    // matching the no-onboarding intent in BUILD-SPEC.md §8.
    if (allWords.length === 0) addEditDetails.open = true;
    renderLevelTabs();
    renderList();
  }

  searchInput.addEventListener('input', renderList);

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
      const word = await getWord(id);
      if (!word) return;
      editingId = id;
      trInput.value = word.tr;
      enInput.value = word.en;
      exampleInput.value = word.example || '';
      tagsInput.value = word.tags || '';
      addEditSummary.textContent = 'Edit word';
      saveBtn.textContent = 'Save changes';
      cancelBtn.hidden = false;
      dupWarning.hidden = true;
      addEditDetails.open = true;
      expandedId = null;
      renderList();
      addEditDetails.scrollIntoView({ block: 'start', behavior: 'smooth' });
      trInput.focus();
      return;
    }

    if (btn.dataset.action === 'delete') {
      const word = await getWord(id);
      if (!word) return;
      if (!confirm(`Delete ${firstAlt(word.tr)}?`)) return;
      await softDeleteWord(id);
      if (editingId === id) resetForm();
      if (expandedId === id) expandedId = null;
      await loadWords();
    }
  });

  cancelBtn.addEventListener('click', resetForm);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const tr = trInput.value.trim();
    const en = enInput.value.trim();
    const example = exampleInput.value.trim();
    const tags = tagsInput.value.trim();
    if (!tr || !en) return;

    const words = await listWords();
    const trKey = normalise(firstAlt(tr));
    const duplicate = words.find(w => w.id !== editingId && normalise(firstAlt(w.tr)) === trKey);

    const wasAdd = !editingId;
    if (editingId) {
      await updateWord(editingId, { tr, en, example, tags });
    } else {
      await addWord({ tr, en, example, tags });
    }

    resetForm();

    if (wasAdd) {
      sessionAddedCount++;
      addCountEl.hidden = false;
      addCountEl.textContent = `${sessionAddedCount} added`;
    }

    if (duplicate) {
      dupWarning.hidden = false;
      dupWarning.textContent = `${firstAlt(tr)} already exists — saved anyway.`;
    }

    await loadWords();
  });

  // --- Backup: export the whole dataset (content + Leitner progress) as a
  // CSV file, and re-import it later — either to restore after data loss or
  // to bulk-add new words in the same format.

  const exportBtn = root.querySelector('#backup-export');
  const fileInput = root.querySelector('#backup-file');
  const backupHint = root.querySelector('#backup-hint');
  const importStatus = root.querySelector('#import-status');
  const importPreview = root.querySelector('#import-preview');
  const importConfirmBtn = root.querySelector('#import-confirm');
  const deleteAllBtn = root.querySelector('#delete-all');

  let pendingImport = []; // [{ row, existing, decision: 'add'|'skip'|'overwrite' }]

  // There's no server copy of this data — CLAUDE.md non-negotiable 5 asks
  // for a gentle, non-nagging nudge rather than silence.
  const STALE_BACKUP_DAYS = 14;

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

  exportBtn.addEventListener('click', async () => {
    const rows = await exportBackupRows();
    const csv = wordsToCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `turkish-words-backup-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    await setMetaValue('last_backup_at', new Date().toISOString());
    await refreshBackupHint();
  });

  // Full, permanent wipe — the escape hatch for someone who wants to start
  // over. Two confirmations because there is no undo and no cloud copy.
  deleteAllBtn.addEventListener('click', async () => {
    const count = allWords.length;
    if (count === 0) return;
    const proceed = confirm(
      `Delete all ${count} word${count === 1 ? '' : 's'} and every bit of progress? This cannot be undone.`
    );
    if (!proceed) return;
    const typed = prompt('Type DELETE to confirm.');
    if (typed !== 'DELETE') return;

    await deleteAllData();
    resetForm();
    activeLevel = null;
    await loadWords();
    await refreshBackupHint();
  });

  function renderImportPreview() {
    if (pendingImport.length === 0) {
      importPreview.hidden = true;
      importConfirmBtn.hidden = true;
      return;
    }
    importPreview.hidden = false;
    importConfirmBtn.hidden = false;
    const toImport = pendingImport.filter(p => p.decision !== 'skip').length;
    importConfirmBtn.textContent = `Import ${toImport} word${toImport === 1 ? '' : 's'}`;

    importPreview.innerHTML = pendingImport
      .map((p, i) => {
        const label = `${escapeHtml(firstAlt(p.row.tr))} — ${escapeHtml(firstAlt(p.row.en))}`;
        if (!p.existing) {
          return `<li class="import-row"><span>${label}</span><span class="badge badge-new">New</span></li>`;
        }
        return `
          <li class="import-row">
            <span>${label}</span>
            <span class="import-row-actions">
              <button type="button" class="link-btn${p.decision === 'skip' ? ' import-choice-active' : ''}" data-action="skip" data-i="${i}">Skip</button>
              <button type="button" class="link-btn${p.decision === 'overwrite' ? ' import-choice-active' : ''}" data-action="overwrite" data-i="${i}">Overwrite</button>
            </span>
          </li>`;
      })
      .join('');
  }

  importPreview.addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const i = Number(btn.dataset.i);
    pendingImport[i].decision = btn.dataset.action;
    renderImportPreview();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;

    const text = await file.text();
    const rows = csvToRows(text).map(parseImportRow).filter(r => r.tr && r.en);

    if (rows.length === 0) {
      importStatus.hidden = false;
      importStatus.textContent = 'No valid rows found in that file.';
      pendingImport = [];
      renderImportPreview();
      return;
    }

    pendingImport = [];
    for (const row of rows) {
      const existing = await findWordByTr(row.tr);
      pendingImport.push({ row, existing, decision: existing ? 'skip' : 'add' });
    }

    importStatus.hidden = false;
    const dupCount = pendingImport.filter(p => p.existing).length;
    importStatus.textContent = dupCount
      ? `${rows.length} rows read — ${dupCount} already exist. Choose skip or overwrite for each.`
      : `${rows.length} new words ready to import.`;

    renderImportPreview();
  });

  importConfirmBtn.addEventListener('click', async () => {
    for (const p of pendingImport) {
      if (p.decision === 'skip') continue;
      if (p.decision === 'overwrite' && p.existing) {
        await overwriteWordWithImportRow(p.existing.id, p.row);
      } else {
        await importNewWord(p.row);
      }
    }
    pendingImport = [];
    importStatus.hidden = true;
    renderImportPreview();
    await loadWords();
  });

  await loadWords();
  await refreshBackupHint();
  trInput.focus();

  return {
    filterByLevel(level) {
      activeLevel = level;
      wordsListDetails.open = true;
      renderLevelTabs();
      renderList();
      wordsListDetails.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  };
}
