/** Single source of truth for the chart colors that Recharts needs as raw
 * hex strings (Tailwind's `navy`/`gold` classes only affect DOM elements,
 * not SVG props passed to Recharts). Matches the `navy`/`gold` tokens in
 * tailwind.config.js -- keep both in sync if the palette changes again. */
export const COLOR_PRIMARY = "#7B4DFF"; // Party 1 -- purple
export const COLOR_SECONDARY = "#F2B705"; // Party 2 -- yellow

/** One color per comparison slot (Party 1, 2, 3, ...). The first three
 * are the theme's purple / yellow / ink; the rest stay distinguishable
 * for comparisons of 10-20 parties. */
export const PERSON_COLORS = [
  COLOR_PRIMARY, // purple
  COLOR_SECONDARY, // yellow
  "#1E1B3A", // ink
  "#F28C28", // orange
  "#2BA84A", // green
  "#3A86C8", // blue
  "#D1495B", // crimson
  "#14B8A6", // turquoise
  "#0E9F8E", // teal
  "#8D6E63", // taupe
  "#C2185B", // magenta
  "#9E9D24", // olive
  "#00838F", // dark cyan
  "#5D4037", // brown
  "#EF6C6C", // salmon
  "#1565C0", // royal blue
  "#558B2F", // moss
  "#8D99AE", // grey
  "#455A64", // slate
  "#0EA5E9", // sky
];

export function personColor(slot: number): string {
  return PERSON_COLORS[slot % PERSON_COLORS.length];
}

// Extra chart tones used for grid lines / muted series so pages don't
// hardcode hex strings that drift from the theme.
export const COLOR_GRID = "#EEEAFB";
export const COLOR_MUTED = "#8E89A8";

/** A party colour that is safe to use for TEXT on a white background: light
 * colours (the theme's yellow) are darkened until they are readable;
 * dark colours are returned unchanged. */
export function readableColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum < 0.4) return hex;
  const k = 0.38 / lum; // darken towards >=4.5:1 contrast on white
  r = Math.round(r * k); g = Math.round(g * k); b = Math.round(b * k);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
