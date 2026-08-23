export function firstAlt(field) {
  return String(field || '').split('|')[0].trim();
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Shared by stats.js and words.js — both need "which cards belong to this
// word" and neither owns the other, so the grouping lives here instead of
// being duplicated.
export function groupCardsByWord(cards) {
  const map = new Map();
  cards.forEach(c => {
    if (!map.has(c.word_id)) map.set(c.word_id, {});
    map.get(c.word_id)[c.direction] = c;
  });
  return map;
}
