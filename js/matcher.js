// matcher.js — answer normalisation and comparison. Pure functions only:
// no DOM, no I/O.

// 'I'.toLocaleLowerCase('tr') gives 'ı', which has no NFD decomposition and
// survives diacritic-stripping untouched. Map it (and the other Turkish
// letters) explicitly, and only after the locale lowercase — running the map
// first would miss the 'I' -> 'ı' case entirely.
const TR_MAP = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'ş': 's', 'ç': 'c', 'ö': 'o', 'ü': 'u' };

export function normalise(s) {
  let out = String(s || '').trim().replace(/\s+/g, ' ');
  out = out.toLocaleLowerCase('tr');
  out = out
    .split('')
    .map(ch => TR_MAP[ch] || ch)
    .join('');
  out = out.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  out = out.replace(/[^\p{L}\p{N}\s]/gu, '');
  out = out.replace(/^(to|the|an|a)\s+/, '');
  return out.trim().replace(/\s+/g, ' ');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

// Length brackets shifted down one from the doc's literal table so a
// 4-letter word gets 1 char of tolerance — matching sync-engine.md's own
// worked example (`kedy` vs `kedi` -> typo), which the literal 1-4=>0
// table contradicts.
function toleranceFor(len) {
  if (len <= 3) return 0;
  if (len <= 8) return 1;
  return 2;
}

/**
 * @param typed the raw typed answer
 * @param accepted the raw '|'-separated accepted-answers field
 * @returns { result: 'correct' | 'typo' | 'wrong', matched, canonical }
 */
export function checkAnswer(typed, accepted) {
  const typedNorm = normalise(typed);
  const alts = String(accepted || '')
    .split('|')
    .map(a => a.trim())
    .filter(Boolean);
  const canonical = alts[0] ?? '';

  let bestTypo = null;

  for (const alt of alts) {
    const altNorm = normalise(alt);
    if (typedNorm === altNorm) {
      return { result: 'correct', matched: alt, canonical };
    }
    const distance = levenshtein(typedNorm, altNorm);
    const tolerance = toleranceFor(altNorm.length);
    if (distance <= tolerance && (!bestTypo || distance < bestTypo.distance)) {
      bestTypo = { matched: alt, distance };
    }
  }

  if (bestTypo) {
    return { result: 'typo', matched: bestTypo.matched, canonical };
  }

  return { result: 'wrong', matched: null, canonical };
}
