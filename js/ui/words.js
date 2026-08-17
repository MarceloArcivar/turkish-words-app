import { addWord, updateWord, softDeleteWord, listWords, getWord } from '../db.js';
import { normalise } from '../matcher.js';
import { firstAlt, escapeHtml } from './format.js';

export async function renderAddEdit(root) {
  root.innerHTML = `
    <div class="screen">
      <h1 class="screen-title">Add word</h1>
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
        </div>
      </form>

      <h2 class="screen-title-sm">Words</h2>
      <ul id="word-list" class="word-list"></ul>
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
  const titleEl = root.querySelector('.screen-title');
  const list = root.querySelector('#word-list');

  function resetForm() {
    editingId = null;
    form.reset();
    dupWarning.hidden = true;
    cancelBtn.hidden = true;
    titleEl.textContent = 'Add word';
    saveBtn.textContent = 'Save';
  }

  async function refreshList() {
    const words = await listWords();
    list.innerHTML =
      words
        .map(
          w => `
        <li class="word-row" data-id="${w.id}">
          <div class="word-row-text">
            <span class="word-tr">${escapeHtml(firstAlt(w.tr))}</span>
            <span class="word-en">${escapeHtml(firstAlt(w.en))}</span>
          </div>
          <div class="word-row-actions">
            <button type="button" class="link-btn" data-action="edit" data-id="${w.id}">Edit</button>
            <button type="button" class="link-btn link-btn-danger" data-action="delete" data-id="${w.id}">Delete</button>
          </div>
        </li>`
        )
        .join('') || '<li class="word-list-empty">No words yet.</li>';
  }

  list.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;

    if (btn.dataset.action === 'edit') {
      const word = await getWord(id);
      if (!word) return;
      editingId = id;
      trInput.value = word.tr;
      enInput.value = word.en;
      exampleInput.value = word.example || '';
      tagsInput.value = word.tags || '';
      titleEl.textContent = 'Edit word';
      saveBtn.textContent = 'Save changes';
      cancelBtn.hidden = false;
      dupWarning.hidden = true;
      trInput.focus();
      return;
    }

    if (btn.dataset.action === 'delete') {
      const word = await getWord(id);
      if (!word) return;
      if (!confirm(`Delete ${firstAlt(word.tr)}?`)) return;
      await softDeleteWord(id);
      if (editingId === id) resetForm();
      await refreshList();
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

    if (editingId) {
      await updateWord(editingId, { tr, en, example, tags });
    } else {
      await addWord({ tr, en, example, tags });
    }

    resetForm();

    if (duplicate) {
      dupWarning.hidden = false;
      dupWarning.textContent = `${firstAlt(tr)} already exists — saved anyway.`;
    }

    await refreshList();
  });

  await refreshList();
  trInput.focus();
}
