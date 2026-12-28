// Inline SVG, because the self-hosted fonts have no arrow or tick glyphs.
// Decorative: every use sits next to text or inside a labelled element.
function icon(paths) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
}

export const ICONS = {
  arrow: icon('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  chevron: icon('<path d="M9 5l7 7-7 7"/>'),
  tick: icon('<path d="M5 12.5l5 5L19 7.5"/>'),
  cross: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  search: icon('<circle cx="10" cy="10" r="5.5"/><path d="M14.2 14.2L20 20"/>'),
  swap: icon('<path d="M4 9h15M8 5L4 9l4 4M20 15H5M16 11l4 4-4 4"/>'),
  classList: icon('<rect x="5.5" y="5" width="13" height="16" rx="2.5"/><path d="M9 3h6v4H9zM9 12h6M9 16h6"/>'),
  slipping: icon('<path d="M3 7l6 6 4-4 8 8M21 11v6h-6"/>'),
  flag: icon('<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>'),
  practice: icon('<path d="M20 12a8 8 0 1 1-3-6.2M20 3v4.5h-4.5M8.5 10.5h7M8.5 14h4.5"/>')
};
