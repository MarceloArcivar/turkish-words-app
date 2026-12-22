import {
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
import { LEVEL_MASTERED, LEVEL_NEW, todayString } from '../scheduler.js';
import { BOXES, BOX_DONE, BOX_NEW, boxOf, classDate, groupByClass, hasTag, isSlipping } from '../wordstats.js';
import { openEditSheet } from './addsheet.js';
import { firstAlt, escapeHtml, classLabel, formatShortDate, groupCardsByWord } from './format.js';
import { ICONS } from './icons.js';
import { takeMessageHtml } from './nav.js';
import { wordsToCsv, csvToRows, parseImportRow } from '../backup.js';
import { renderAccount } from './account.js';
import { getSyncState } from '../sync.js';

const STALE_BACKUP_DAYS = 14;
const PAGE_SIZE = 50;

const CHIPS = [
  { label: 'All', filter: null },
  { label: 'Learning', filter: { type: 'learning' } },
  { label: 'Mastered', filter: { type: 'mastered' } },
  { label: 'Slipping', filter: { type: 'slipping' } }
];

// One row of five: the card's Leitner box in miniature.
function miniBoxHtml(card) {
  const level = card?.level ?? LEVEL_NEW;
  return `<span class="mini-box">${BOXES.map(b => `<i${b === level ? ' class="filled"' : ''}></i>`).join('')}</span>`;
}

function progressHtml(cards) {
  if (boxOf(cards) === BOX_DONE) return `<span class="word-mastered">${ICONS.tick}Mastered</span>`;
  const label = `${directionLabel(cards.tr_to_en)} from Turkish, ${directionLabel(cards.en_to_tr).toLowerCase()} from English`;
  return `<span class="word-boxes" role="img" aria-label="${label}">${miniBoxHtml(cards.tr_to_en)}${miniBoxHtml(cards.en_to_tr)}</span>`;
}

function directionLabel(card) {
  if (!card || card.level === LEVEL_NEW) return 'Not met yet';
  return card.level >= LEVEL_MASTERED ? 'Mastered' : `Box ${card.level}`;
}

function directionDetail(card) {
  return directionLabel(card) + (card?.due_at ? ` · due ${formatShortDate(card.due_at)}` : '');
}

// The hand-off for Today and Progress, which open Words already filtered: the
// router only passes a root element, not params. { type: 'level', level } |
// { type: 'tag', tag } | { type: 'learning' | 'mastered' | 'slipping' }
let pendingFilter = null;

export function requestWordFilter(filter) {
  pendingFilter = filter;
}

// Search, filters, then the list. Rows expand in place — the page position is
// the user's context, and navigating to a detail route would lose it.
export async function renderWords(root) {
  const today = todayString();
  root.innerHTML = `
    ${takeMessageHtml()}
    <div class="section-head">
      <h1 class="page-title">Words</h1>
      <p class="section-meta" id="words-count"></p>
    </div>
    <label class="search-field">
      ${ICONS.search}
      <input id="word-search" type="search" placeholder="Search Turkish or English" aria-label="Search words" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
    </label>
    <div class="chips" id="word-chips" role="group" aria-label="Show"></div>
    <div id="word-list"></div>
  `;

  const wordsCount = root.querySelector('#words-count');
  const list = root.querySelector('#word-list');
  const searchInput = root.querySelector('#word-search');
  const chipsEl = root.querySelector('#word-chips');

  let allWords = [];
  let cardsByWord = new Map();
  let filter = pendingFilter;
  pendingFilter = null;
  let expandedId = null;
  let showAll = false;

  // Diacritic-insensitive on either field, via the matcher's own normalise()
  // — so searching "gormek" finds "görmek" (design-spec.md §7).
  function matchesQuery(word, query) {
    if (!query) return true;
    return normalise(word.tr).includes(query) || normalise(word.en).includes(query);
  }

  function matchesFilter(word) {
    if (!filter) return true;
    if (filter.type === 'tag') return hasTag(word, filter.tag);
    const cards = cardsByWord.get(word.id);
    if (filter.type === 'slipping') return isSlipping(cards);
    const box = boxOf(cards);
    if (filter.type === 'level') return box === filter.level;
    if (filter.type === 'mastered') return box === BOX_DONE;
    return box !== BOX_NEW && box !== BOX_DONE;
  }

  // A box or a class has no chip of its own. It gets one, in front, only
  // while it is on; tapping it clears it.
  function renderChips() {
    const special = filter?.type === 'level' || filter?.type === 'tag';
    const specialLabel = special && (filter.type === 'level' ? `Box ${filter.level}` : classLabel(classDate(filter.tag), today));
    chipsEl.innerHTML =
      (special ? `<button type="button" class="chip" aria-pressed="true" data-chip="0">${specialLabel}${ICONS.cross}</button>` : '') +
      CHIPS.map(({ label, filter: f }, i) => {
        const on = !special && (f?.type ?? null) === (filter?.type ?? null);
        return `<button type="button" class="chip" aria-pressed="${on}" data-chip="${i}">${label}${f ? '' : ` ${allWords.length}`}</button>`;
      }).join('');
  }

  function renderRow(w) {
    const cards = cardsByWord.get(w.id) || {};
    const expanded = expandedId === w.id;
    const row = `
      <button type="button" class="word-row" data-action="toggle" data-id="${w.id}" aria-expanded="${expanded}">
        <span class="word-row-text">
          <span class="word-tr" lang="tr">${escapeHtml(firstAlt(w.tr))}</span>
          <span class="word-en">${escapeHtml(firstAlt(w.en))}</span>
        </span>
        ${progressHtml(cards)}
      </button>`;
    if (!expanded) return `<li>${row}</li>`;

    const correct = (cards.tr_to_en?.correct_count || 0) + (cards.en_to_tr?.correct_count || 0);
    const wrong = (cards.tr_to_en?.wrong_count || 0) + (cards.en_to_tr?.wrong_count || 0);
    const example = firstAlt(w.example);
    return `<li>${row}
      <div class="word-detail">
        ${example ? `<p class="word-detail-example">&ldquo;${escapeHtml(example)}&rdquo;</p>` : ''}
        <p class="word-detail-row"><span>Turkish to English</span><span>${directionDetail(cards.tr_to_en)}</span></p>
        <p class="word-detail-row"><span>English to Turkish</span><span>${directionDetail(cards.en_to_tr)}</span></p>
        <p class="word-detail-row"><span>Answered</span><span>${correct} right · ${wrong} wrong</span></p>
        <div class="word-detail-actions">
          <button type="button" class="btn-outline" data-action="edit" data-id="${w.id}">Edit</button>
          <button type="button" class="btn-outline btn-outline-danger" data-action="delete" data-id="${w.id}">Delete</button>
        </div>
      </div></li>`;
  }

  function groupsFor(words) {
    // A word may also belong to a newer class; inside a class filter it must
    // not be filed under that one.
    if (filter?.type === 'tag') return words.length ? [{ date: classDate(filter.tag), words }] : [];
    return groupByClass(words);
  }

  function renderList() {
    const query = normalise(searchInput.value);
    const filtered = allWords.filter(w => matchesQuery(w, query) && matchesFilter(w));
    if (filtered.length === 0) {
      list.innerHTML = `<p class="word-list-empty">${allWords.length ? 'No matches.' : 'No words yet.'}</p>`;
      return;
    }

    let room = showAll ? Infinity : PAGE_SIZE;
    let html = '';
    for (const group of groupsFor(filtered)) {
      if (room <= 0) break;
      const visible = group.words.slice(0, room);
      room -= visible.length;
      html += `
        <section>
          <h2 class="word-group">${group.date ? classLabel(group.date, today) : 'Other words'}</h2>
          <ul class="word-list">${visible.map(renderRow).join('')}</ul>
        </section>`;
    }
    if (!showAll && filtered.length > PAGE_SIZE) {
      html += `<button type="button" class="btn-outline word-list-more" data-action="show-all">Show all ${filtered.length}</button>`;
    }
    list.innerHTML = html;
  }

  async function loadWords() {
    const [words, cards] = await Promise.all([listWords(), listCards()]);
    const collator = new Intl.Collator('tr');
    allWords = words.sort((a, b) => collator.compare(a.tr, b.tr));
    cardsByWord = groupCardsByWord(cards);
    wordsCount.textContent = `${allWords.length} in your box`;
    renderChips();
    renderList();
  }

  searchInput.addEventListener('input', () => {
    showAll = false;
    renderList();
  });

  chipsEl.addEventListener('click', e => {
    const chip = e.target.closest('[data-chip]');
    if (!chip) return;
    const index = Number(chip.dataset.chip);
    filter = CHIPS[index].filter;
    showAll = false;
    renderChips();
    renderList();
  });

  list.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;

    if (action === 'show-all') {
      showAll = true;
      renderList();
      return;
    }

    if (action === 'toggle') {
      expandedId = expandedId === id ? null : id;
      renderList();
      list.querySelector(`.word-row[data-id="${id}"]`).focus({ preventScroll: true });
      return;
    }

    const word = allWords.find(w => w.id === id);
    if (!word) return;
    if (action === 'edit') {
      openEditSheet(word, { onSaved: loadWords });
      return;
    }
    if (!confirm(`Delete ${firstAlt(word.tr)}?`)) return;
    await softDeleteWord(id);
    expandedId = null;
    await loadWords();
  });

  await loadWords();
}

// A quiet section at the bottom: export, import, account, erase — in
// increasing order of danger. Sync is optional, so the CSV stays the backup
// that works without an account.
export async function renderDataPanel(root, { onDataChanged } = {}) {
  root.innerHTML = `
    <section class="data-section">
      <h2 class="section-title">Your data</h2>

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

      <h3 class="account-title">Account</h3>
      <div id="account-panel" class="account-panel"></div>

      <button type="button" class="data-action data-danger" id="erase-toggle">Erase everything</button>
      <div id="erase-panel" class="danger-panel" hidden>
        <p>This deletes every word and all progress on this device. This cannot be undone.</p>
        <p id="erase-sync-note" hidden>You're signed in, so your words will come back from your account on the next sync. To keep this device empty, sign out first.</p>
        <button type="button" class="btn-outline" id="erase-export">Export a backup first</button>
        <label class="field">
          <span class="field-label">Type DELETE to confirm</span>
          <input id="erase-confirm-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>
        <div class="form-actions">
          <button type="button" class="btn-danger" id="erase-confirm" disabled>Erase everything</button>
          <button type="button" class="btn-quiet" id="erase-cancel">Cancel</button>
        </div>
      </div>
    </section>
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

  // Erasing is a tombstone-free full wipe of this device only (deleteAllData,
  // db.js): nothing is sent to the server, so a signed-in device simply pulls
  // the account again. A typed confirmation is the only safeguard against a
  // mis-tap at the bottom of a long scroll.
  eraseToggleBtn.addEventListener('click', () => {
    erasePanel.hidden = !erasePanel.hidden;
    root.querySelector('#erase-sync-note').hidden = !getSyncState().user;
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

  // Nothing in the account block waits on the network before drawing; sync
  // state lives in sync.js and the block only reflects it.
  renderAccount(root.querySelector('#account-panel'), { onExport: exportCsv });
}
