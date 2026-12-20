export function firstAlt(field) {
  return String(field || '').split('|')[0].trim();
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Shared by today.js, stats.js and words.js — all need "which cards belong to this
// word" and none owns the other, so the grouping lives here instead of
// being duplicated.
export function groupCardsByWord(cards) {
  const map = new Map();
  cards.forEach(c => {
    if (!map.has(c.word_id)) map.set(c.word_id, {});
    map.get(c.word_id)[c.direction] = c;
  });
  return map;
}

export function plural(n, noun) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function localDate(dateStr) {
  return new Date(`${dateStr}T00:00:00`);
}

// "18 Dec"
export function formatShortDate(dateStr) {
  return localDate(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// "Pazar · 20 Aralık"
export function formatTurkishDate(dateStr) {
  const date = localDate(dateStr);
  const weekday = date.toLocaleDateString('tr', { weekday: 'long' });
  return `${weekday} · ${date.toLocaleDateString('tr', { day: 'numeric', month: 'long' })}`;
}
