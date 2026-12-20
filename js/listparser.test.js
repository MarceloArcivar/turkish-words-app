import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseList } from './listparser.js';

function pairsOf(text, existing) {
  return parseList(text, existing).pairs.map(p => [p.tr, p.en]);
}

test('Turkish-first list, with and without a space before the colon', () => {
  assert.deepEqual(pairsOf('güzel : beautiful\nçocuk: child\ngitmek : to go'), [
    ['güzel', 'beautiful'],
    ['çocuk', 'child'],
    ['gitmek', 'to go']
  ]);
});

test('English-first list, where a line with no signal follows the majority', () => {
  assert.deepEqual(pairsOf('beautiful : güzel\nto go : gitmek\ncat : kedi'), [
    ['güzel', 'beautiful'],
    ['gitmek', 'to go'],
    ['kedi', 'cat']
  ]);
});

test('mixed list is decided line by line', () => {
  assert.deepEqual(pairsOf('güzel : beautiful\nto see : görmek\nkitaplar : books\nhouses : evler'), [
    ['güzel', 'beautiful'],
    ['görmek', 'to see'],
    ['kitaplar', 'books'],
    ['evler', 'houses']
  ]);
});

test('a fully ambiguous list, or a tie, is read as Turkish first', () => {
  assert.deepEqual(pairsOf('kedi : cat\nev : house'), [['kedi', 'cat'], ['ev', 'house']]);
  assert.deepEqual(pairsOf('güzel : nice\nchild : çocuk\nkedi : cat')[2], ['kedi', 'cat']);
});

test('numbering and bullets are stripped', () => {
  const text = '1. güzel : beautiful\n2) kedi : cat\n- ev : house\n• su : water\n3.\tçay\ttea\n- 4. süt : milk';
  assert.deepEqual(pairsOf(text), [
    ['güzel', 'beautiful'],
    ['kedi', 'cat'],
    ['ev', 'house'],
    ['su', 'water'],
    ['çay', 'tea'],
    ['süt', 'milk']
  ]);
});

test('a suffix entry keeps its leading dash', () => {
  assert.deepEqual(pairsOf('-ler : plural suffix'), [['-ler', 'plural suffix']]);
});

test('every separator is recognised', () => {
  for (const sep of ['\t', ':', ' : ', ' – ', ' — ', ' - ', '=', ' = ', '→', ' → ', '->', ' -> ']) {
    assert.deepEqual(pairsOf(`güzel${sep}beautiful`), [['güzel', 'beautiful']], JSON.stringify(sep));
  }
});

test('only the first separator splits, and a hyphenated word is not split', () => {
  assert.deepEqual(pairsOf('saat : clock - hour'), [['saat', 'clock - hour']]);
  assert.deepEqual(pairsOf('kayınvalide : mother-in-law'), [['kayınvalide', 'mother-in-law']]);
});

test('blank lines, extra spaces and Windows line endings are ignored', () => {
  const { pairs, unreadable } = parseList('\r\n\r\n   güzel   :   very   beautiful  \r\n   \r\n');
  assert.deepEqual(pairs, [{ line: 3, tr: 'güzel', en: 'very beautiful' }]);
  assert.deepEqual(unreadable, []);
});

test('several meanings on either side become | alternatives', () => {
  assert.deepEqual(pairsOf('güzel : beautiful, pretty'), [['güzel', 'beautiful|pretty']]);
  assert.deepEqual(pairsOf('beautiful / pretty : güzel'), [['güzel', 'beautiful|pretty']]);
  assert.deepEqual(pairsOf('siyah, kara : black'), [['siyah|kara', 'black']]);
});

test('a comma inside brackets does not split a meaning', () => {
  assert.deepEqual(pairsOf('gitmek : to go (by car, by bus), to leave'), [
    ['gitmek', 'to go (by car, by bus)|to leave']
  ]);
});

test('a line with no separator is kept as unreadable', () => {
  const { pairs, unreadable } = parseList('güzel : beautiful\nkelebek butterfly');
  assert.equal(pairs.length, 1);
  assert.deepEqual(unreadable, [{ line: 2, text: 'kelebek butterfly' }]);
});

test('greeting, heading and sign-off lines are kept as unreadable', () => {
  const { pairs, unreadable } = parseList(
    'Merhaba Marcelo!\nBugünkü kelimeler:\ngüzel : beautiful\nDers 18:30\nhttps://example.com/j?pwd=abc\nGörüşürüz 👋'
  );
  assert.deepEqual(pairs.map(p => p.tr), ['güzel']);
  assert.deepEqual(unreadable.map(u => u.line), [1, 2, 4, 5, 6]);
});

test('Turkish capitals: İ and I', () => {
  assert.deepEqual(pairsOf('WATER : İÇMEK\nİYİ : GOOD\nTO WARM UP : ISINMAK'), [
    ['İÇMEK', 'WATER'],
    ['İYİ', 'GOOD'],
    ['ISINMAK', 'TO WARM UP']
  ]);
});

test('capital I matches an existing ı word', () => {
  const existing = [{ tr: 'ılık', en: 'lukewarm' }];
  assert.deepEqual(pairsOf('TEPID : ILIK', existing), [['ILIK', 'TEPID']]);
});

test('an existing word settles an otherwise ambiguous line', () => {
  const existing = [{ tr: 'kedi', en: 'cat|kitty' }];
  assert.deepEqual(pairsOf('feline : kedi', existing), [['kedi', 'feline']]);
  assert.deepEqual(pairsOf('kitty : pisi', existing), [['pisi', 'kitty']]);
});

test('"an" alone is the Turkish word, not the English article', () => {
  assert.deepEqual(pairsOf('an : moment'), [['an', 'moment']]);
  assert.deepEqual(pairsOf('an apple : elma'), [['elma', 'an apple']]);
});

test('English words ending like a Turkish plural are not mistaken for one', () => {
  assert.deepEqual(pairsOf('para : dollar'), [['para', 'dollar']]);
});

test('decomposed letters are recognised and stored composed', () => {
  assert.deepEqual(pairsOf('beautiful : güzel'.normalize('NFD')), [['güzel', 'beautiful']]);
});

test('empty input gives empty results', () => {
  assert.deepEqual(parseList(''), { pairs: [], unreadable: [] });
  assert.deepEqual(parseList(undefined), { pairs: [], unreadable: [] });
});
