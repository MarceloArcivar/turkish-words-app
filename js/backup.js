// backup.js — CSV encoding/decoding for the manual backup/bulk-import
// feature. Pure functions only: no DOM, no db.

const COLUMNS = ['tr', 'en', 'example', 'tags', 'level_tr_to_en', 'due_tr_to_en', 'level_en_to_tr', 'due_en_to_tr'];

function csvField(value) {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

// rows: array of { tr, en, example, tags, trToEnCard, enToTrCard }
export function wordsToCsv(rows) {
  const lines = [COLUMNS.join(',')];
  for (const row of rows) {
    const fields = [
      row.tr,
      row.en,
      row.example || '',
      row.tags || '',
      row.trToEnCard ? row.trToEnCard.level : '',
      row.trToEnCard ? row.trToEnCard.due_at || '' : '',
      row.enToTrCard ? row.enToTrCard.level : '',
      row.enToTrCard ? row.enToTrCard.due_at || '' : ''
    ];
    lines.push(fields.map(csvField).join(','));
  }
  return lines.join('\n');
}

// Minimal RFC4180 parser: handles quoted fields, escaped quotes, commas
// and newlines inside quotes.
function parseCsvTable(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ',') {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
      continue;
    }
    field += c;
    i++;
  }
  row.push(field);
  rows.push(row);

  return rows;
}

// Returns array of plain objects keyed by header, trimmed, blank lines skipped.
export function csvToRows(text) {
  const table = parseCsvTable(String(text || '').trim());
  if (table.length === 0) return [];
  const header = table[0].map(h => h.trim());
  return table
    .slice(1)
    .filter(r => r.some(c => c.trim() !== ''))
    .map(r => {
      const obj = {};
      header.forEach((h, i) => {
        obj[h] = (r[i] ?? '').trim();
      });
      return obj;
    });
}

function toLevel(raw) {
  if (raw === '' || raw === undefined || raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// Normalises a raw csvToRows() object into the shape the importer expects.
export function parseImportRow(raw) {
  return {
    tr: raw.tr || '',
    en: raw.en || '',
    example: raw.example || '',
    tags: raw.tags || '',
    levelTrToEn: toLevel(raw.level_tr_to_en),
    dueTrToEn: raw.due_tr_to_en || null,
    levelEnToTr: toLevel(raw.level_en_to_tr),
    dueEnToTr: raw.due_en_to_tr || null
  };
}
