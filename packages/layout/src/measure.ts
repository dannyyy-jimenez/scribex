import { BOLD, REGULAR } from './metrics.ts';

/** Pinned sticky notes: regular weight, smaller than node titles, so they read as commentary, not components. */
export const NOTE = { size: 12.5, lineHeight: 17, padX: 12, padY: 8, accent: 3 };
export const FONT = {
  size: 14,
  lineHeight: 20,
  /** description text under the title */
  subSize: 12,
  subLineHeight: 16,
  subGap: 3,
  family: "Geist, Helvetica, Arial, 'Liberation Sans', sans-serif",
  /** baseline offset from line centre, as a fraction of font size (Arial: (ascent-descent)/2) */
  baseline: 0.35,
};

export function textWidth(s: string, size = FONT.size, bold = false): number {
  const t = bold ? BOLD : REGULAR;
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 32 && c <= 126) w += t[c - 32];
    else if (c >= 0x2e80) w += 1000; // CJK, emoji: full width
    else if (c >= 0xd800 && c <= 0xdfff) { w += 500; } // surrogate halves of emoji
    else w += 556;
  }
  return (w * size) / 1000;
}

function greedy(words: string[], max: number, size: number, bold: boolean): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && textWidth(next, size, bold) > max) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Balanced word wrap: same number of lines as greedy, but as even as possible. */
export function wrap(label: string, max: number, size = FONT.size, bold = false): string[] {
  const out: string[] = [];
  for (const para of label.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    const g = greedy(words, max, size, bold);
    if (g.length < 2) { out.push(...g); continue; }
    let lo = max / g.length, hi = max, best = g;
    for (let i = 0; i < 12 && hi - lo > 1; i++) {
      const mid = (lo + hi) / 2;
      const t = greedy(words, mid, size, bold);
      if (t.length <= g.length) { best = t; hi = mid; } else lo = mid;
    }
    out.push(...best);
  }
  return out;
}

/** A group's label: its title, and the description after ' | ' when there is one. */
export function splitGroupLabel(label: string): { label: string; desc?: string } {
  const { title, desc } = splitLabel(label);
  return desc ? { label: title, desc } : { label: title };
}

/** "Title | description" → parts. The description is optional. */
export function splitLabel(label: string): { title: string; desc?: string } {
  const i = label.indexOf(' | ');
  return i < 0 ? { title: label } : { title: label.slice(0, i), desc: label.slice(i + 3) };
}
