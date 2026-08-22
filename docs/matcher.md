# matcher.md

Answer matching (`matcher.js`). Pure — gets its own doc because it is one of
the places the app can feel broken while being technically correct.

## 1. Normalisation

Applied to both the typed answer and every accepted answer before comparison.

```js
export function normalise(s) { ... }
```

1. Trim, collapse internal whitespace.
2. Lowercase with `toLocaleLowerCase('tr')`.
3. Strip diacritics (see below).
4. Remove punctuation and apostrophes.
5. Strip leading English articles and the infinitive marker: `to `, `the `,
   `a `, `an `.

### The dotless i

Unicode NFD decomposition handles ç, ğ, ö, ş and ü — they are base letters plus
combining marks, so normalising to NFD and stripping the combining range works.

**It does not handle ı.** U+0131 is an atomic codepoint with no decomposition.
It survives NFD untouched, and `görüyorum` typed as `goruyorum` matches while
`ışık` typed as `isik` does not — an inconsistency that will look like a random
bug.

Map it explicitly:

```js
const TR_MAP = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'ş': 's', 'ç': 'c', 'ö': 'o', 'ü': 'u' };
```

Apply the map first, then NFD-strip whatever remains.

Note also that `'I'.toLowerCase()` gives `i` in JavaScript's default locale but
`ı` in Turkish. Using `toLocaleLowerCase('tr')` and then mapping both `ı` and
`i` to `i` makes this wash out — but only if the map runs after the lowercase.

## 2. Comparison

```js
export function checkAnswer(typed, accepted) {
  // accepted: the raw '|'-separated field
  // -> { result: 'correct' | 'typo' | 'wrong', matched, canonical }
}
```

Split `accepted` on `|`, normalise each. Then:

- Exact match on any alternative → `correct`.
- Levenshtein distance within threshold → `typo`.
- Otherwise → `wrong`.

Thresholds, by length of the accepted answer:

| Length | Allowed distance |
|---|---|
| 1–4 | 0 |
| 5–8 | 1 |
| 9+ | 2 |

Short words get no tolerance, because at four characters a one-character
difference is usually a different word.

Return the best result across all alternatives — an exact match on the second
alternative beats a typo match on the first.

## 3. Showing the difference

On a `typo` result, show what was typed against the canonical spelling with
differing characters highlighted. This is where the missing `ğ` gets learned.

Render both in a monospace face so the characters line up vertically. It is the
one place in the app where monospace earns its keep.

## 4. Matching tests

- `goruyorum` matches `görüyorum` → correct (diacritics stripped).
- `isik` matches `ışık` → correct (**the dotless i case — assert this one**).
- `to see` matches `see` and vice versa.
- `to watch` matches `to see|to watch` → correct.
- `gormek` matches `görmek` → correct.
- `germek` against `görmek` → typo (distance 1, length 6).
- `kedi` against `kedi` → correct; `kedy` against `kedi` → typo.
- `at` against `ad` → wrong (length 2, zero tolerance).
- Trailing whitespace and capitals never affect the result.
