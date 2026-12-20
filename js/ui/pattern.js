// The İznik star tile: a square and the same square turned 45 degrees.
// Decoration only, and only ever on cobalt (design-spec.md §1). `id` must be
// unique on the page; `scale` 1 gives the 56px repeat.
export function tilePattern({ id, className, scale = 1 }) {
  const line = `class="tile-line" x="14" y="14" width="28" height="28" stroke-width="${1 / scale}"`;
  return `
    <svg class="${className}" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="${id}" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="scale(${scale})">
          <rect ${line}/>
          <rect ${line} transform="rotate(45 28 28)"/>
          <circle class="tile-dot" cx="28" cy="28" r="2.5"/>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#${id})"/>
    </svg>`;
}
