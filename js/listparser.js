// listparser.js — turns a teacher's pasted word list into Turkish/English
// pairs. Pure functions only: no DOM, no db, no clock.

import { normalise } from './matcher.js';

// A bullet dash needs a space after it, so a suffix entry such as
// "-ler : plural" keeps its dash. A number followed by another digit ("3.30")
// is content, not numbering.
const LIST_MARKER = /^(?:[•·▪◦●*]\s*|[-–—]\s+|\d+[.)](?!\d)\s*)+/;

const SEPARATOR = /\t|:|=|→|->|\s[-–—]\s/g;

const TURKISH_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;

// Matched against normalised words, hence no ı, ş or ü here.
const TURKISH_ENDING = /.(?:mak|mek|lar|ler|lik|luk)$/;

// Everyday English words that happen to end like a Turkish plural.
const ENGLISH_LOOKALIKES = new Set([
  'dollar', 'collar', 'cellar', 'pillar', 'solar', 'polar', 'scholar',
  'popular', 'regular', 'similar', 'particular', 'circular', 'singular',
  'seller', 'smaller', 'taller', 'killer', 'teller', 'ruler', 'butler',
  'boiler', 'cooler', 'trailer', 'traveler', 'traveller', 'toddler'
]);

const ENGLISH_WORDS = new Set(['the', 'to', 'of', 'and', 'my', 'your', 'you', 'with', 'for']);

// q, w and x are not in the Turkish alphabet.
const ENGLISH_LETTERS = /[qwx]/;

const WEIGHT = { known: 4, letters: 3, words: 3, ending: 2 };

// Zero-width characters come along with text copied from chat apps, and NFC
// makes "g + combining breve" the single letter the signals look for.
function cleanLine(raw) {
  return raw.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').normalize('NFC').trim();
}

function splitLine(line) {
  // A lesson link is full of ":" and "=" but is never a word pair.
  if (/https?:\/\//i.test(line)) return null;

  const body = line.replace(LIST_MARKER, '');
  for (const match of body.matchAll(SEPARATOR)) {
    const end = match.index + match[0].length;
    const isClockTime = match[0] === ':' && /\d$/.test(body.slice(0, match.index)) && /^\d/.test(body.slice(end));
    if (isClockTime) continue;

    const left = toAlternatives(body.slice(0, match.index));
    const right = toAlternatives(body.slice(end));
    return left && right ? { left, right } : null;
  }
  return null;
}

// "a, b" and "a / b" become "a|b". Text in brackets is left whole, so
// "to go (by car, by bus)" stays one meaning.
function toAlternatives(side) {
  return (side.match(/(?:\([^)]*\)|[^,/|])+/g) || [])
    .map(alt => alt.trim().replace(/\s+/g, ' '))
    .filter(alt => normalise(alt))
    .join('|');
}

function alternativeKeys(field) {
  return String(field || '').split('|').map(normalise).filter(Boolean);
}

function hasKnown(side, keys) {
  return alternativeKeys(side).some(key => keys.has(key));
}

// Positive means the side looks Turkish, negative means it looks English.
function turkishScore(side, known) {
  // Word by word, because normalise() on the whole side would strip the
  // leading "to" / "the" / "a" that gives English away.
  const phrases = side.split('|').map(alt => alt.split(/\s+/).map(normalise).filter(Boolean));
  const words = phrases.flat();
  // "an" alone is Turkish for "moment", so an article only counts with a noun.
  const hasArticle = phrases.some(p => p.length > 1 && (p[0] === 'a' || p[0] === 'an'));

  let score = 0;
  if (hasKnown(side, known.tr)) score += WEIGHT.known;
  if (hasKnown(side, known.en)) score -= WEIGHT.known;
  if (TURKISH_LETTERS.test(side)) score += WEIGHT.letters;
  if (words.some(w => TURKISH_ENDING.test(w) && !ENGLISH_LOOKALIKES.has(w))) score += WEIGHT.ending;
  if (hasArticle || words.some(w => ENGLISH_WORDS.has(w))) score -= WEIGHT.words;
  if (words.some(w => ENGLISH_LETTERS.test(w))) score -= WEIGHT.ending;
  return score;
}

/**
 * @param text the pasted list
 * @param existingWords words already saved, as [{ tr, en }]
 * @returns { pairs: [{ line, tr, en }], unreadable: [{ line, text }] }
 *   `line` is the 1-based source line; alternatives are '|'-separated.
 */
export function parseList(text, existingWords = []) {
  const known = {
    tr: new Set(existingWords.flatMap(w => alternativeKeys(w.tr))),
    en: new Set(existingWords.flatMap(w => alternativeKeys(w.en)))
  };
  const split = [];
  const unreadable = [];

  String(text || '').split(/\r\n|[\r\n\u2028\u2029]/).forEach((raw, i) => {
    const line = cleanLine(raw);
    if (!line) return;
    const sides = splitLine(line);
    if (!sides) {
      unreadable.push({ line: i + 1, text: line });
      return;
    }
    const lean = Math.sign(turkishScore(sides.left, known) - turkishScore(sides.right, known));
    split.push({ line: i + 1, ...sides, lean });
  });

  // Zero covers both "no line gave a signal" and a tie: Turkish first is the
  // teacher's usual format.
  const turkishFirstByDefault = split.reduce((sum, s) => sum + s.lean, 0) >= 0;

  const pairs = split.map(({ line, left, right, lean }) => {
    const turkishFirst = lean === 0 ? turkishFirstByDefault : lean > 0;
    return turkishFirst ? { line, tr: left, en: right } : { line, tr: right, en: left };
  });

  return { pairs, unreadable };
}
