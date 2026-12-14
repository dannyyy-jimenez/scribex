// Scribex colours by meaning: a node's colour is its role (api, compute, storage, infra, external, error), never a
// value from the source. When source asks for a colour anyway ([fill=#f00], Mermaid `style a fill:#f00`), it is mapped
// to the role whose colour is nearest, so the intent survives and the palette stays consistent.

/** the six roles, as render-svg themes them (light theme strokes): what each colour means */
export type ColourRole = 'external' | 'infra' | 'compute' | 'storage' | 'api' | 'error';

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', gainsboro: '#dcdcdc', whitesmoke: '#f5f5f5',
  red: '#ff0000', darkred: '#8b0000', crimson: '#dc143c', firebrick: '#b22222', maroon: '#800000', tomato: '#ff6347',
  salmon: '#fa8072', lightcoral: '#f08080', coral: '#ff7f50', pink: '#ffc0cb', lightpink: '#ffb6c1', hotpink: '#ff69b4',
  orange: '#ffa500', darkorange: '#ff8c00', gold: '#ffd700', yellow: '#ffff00', lightyellow: '#ffffe0', khaki: '#f0e68c',
  amber: '#ffbf00', brown: '#a52a2a', chocolate: '#d2691e', tan: '#d2b48c', beige: '#f5f5dc', wheat: '#f5deb3',
  green: '#008000', lime: '#00ff00', limegreen: '#32cd32', lightgreen: '#90ee90', darkgreen: '#006400', olive: '#808000',
  seagreen: '#2e8b57', forestgreen: '#228b22', mediumseagreen: '#3cb371', palegreen: '#98fb98', mintcream: '#f5fffa',
  teal: '#008080', cyan: '#00ffff', aqua: '#00ffff', turquoise: '#40e0d0', lightcyan: '#e0ffff',
  blue: '#0000ff', navy: '#000080', darkblue: '#00008b', royalblue: '#4169e1', steelblue: '#4682b4', dodgerblue: '#1e90ff',
  skyblue: '#87ceeb', lightblue: '#add8e6', cornflowerblue: '#6495ed', aliceblue: '#f0f8ff', azure: '#f0ffff',
  slategray: '#708090', slategrey: '#708090', lightslategray: '#778899', lightsteelblue: '#b0c4de',
  purple: '#800080', violet: '#ee82ee', indigo: '#4b0082', magenta: '#ff00ff', fuchsia: '#ff00ff', orchid: '#da70d6',
  lavender: '#e6e6fa', plum: '#dda0dd', thistle: '#d8bfd8', rebeccapurple: '#663399',
};

/** a colour as hue (0-360), saturation and lightness (0-1); undefined when the value is not a colour */
function hsl(value: string): [number, number, number] | undefined {
  const v = value.trim().toLowerCase();
  const hex = NAMED[v] ?? v;
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(hex);
  let r: number, g: number, b: number;
  if (m) {
    const h = m[1].length <= 4 ? [...m[1].slice(0, 3)].map(c => c + c).join('') : m[1].slice(0, 6);
    [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  } else if ((m = /^rgba?\(\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(v))) {
    [r, g, b] = [[m[1], m[2]], [m[3], m[4]], [m[5], m[6]]].map(([n, pct]) => Math.min(1, Number(n) / (pct ? 100 : 255)));
  } else if ((m = /^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(v))) {
    return [Number(m[1]) % 360, Math.min(1, Number(m[2]) / 100), Math.min(1, Number(m[3]) / 100)];
  } else return undefined;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

/**
 * The role whose colour a CSS colour is nearest to, or undefined when the value is not a colour. By hue: red and pink
 * are error, orange and yellow infra, green compute, blue api; slate blues are storage, greys and near-black or
 * near-white are external. Purples have no role of their own and read as api.
 */
export function nearestRole(value: string): ColourRole | undefined {
  const c = hsl(value);
  if (!c) return undefined;
  const [h, s, l] = c;
  if (s < 0.12 || l < 0.08 || l > 0.97) return 'external';
  if (h >= 190 && h < 235 && s < 0.4) return 'storage';
  if (h < 15 || h >= 320) return 'error';
  if (h < 65) return 'infra';
  if (h < 170) return 'compute';
  return 'api';
}
