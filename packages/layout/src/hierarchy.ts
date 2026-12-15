import type { Doc, Style } from '@scribex/core';
import { checkBudget } from './budget.ts';
import type { Scene, SceneNode } from './types.ts';
import { splitLabel, textWidth, wrap } from './measure.ts';

const segmenter: Intl.Segmenter | undefined =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined;

/** Grapheme clusters (emoji, ZWJ sequences), capped so a huge label is not scanned past the cut. */
function graphemes(text: string): string[] {
  let s = text;
  if (s.length > 512) {
    let n = 512;
    const tail = s.charCodeAt(n - 1);
    if (tail >= 0xd800 && tail <= 0xdbff) n--;
    s = s.slice(0, n);
  }
  if (!segmenter) return [...s];
  const out: string[] = [];
  for (const part of segmenter.segment(s)) out.push(part.segment);
  return out;
}

interface Item {
  id: string; label: string; desc?: string; value: number; style?: Style; children: Item[];
  x: number; y: number; r: number;
}

function tree(doc: Doc) {
  const item = (id: string, label: string, value: number, style?: Style): Item =>
    ({ id, label: splitLabel(label).title, desc: splitLabel(label).desc, value, style, children: [], x: 0, y: 0, r: Math.sqrt(value) });
  const root = item('', '', 0);
  const groups = new Map<string, Item>();
  for (const g of doc.groups.values()) groups.set(g.id, item(g.id, g.label, 0, g.style));
  const parent = (id?: string) => id ? groups.get(id) ?? root : root;
  for (const g of doc.groups.values()) parent(g.parent).children.push(groups.get(g.id)!);
  for (const n of doc.nodes.values()) {
    const v = Number(n.style?.value);
    if (!(v > 0 && Number.isFinite(v))) throw Error(`${n.id} needs a positive finite value`);
    parent(n.group).children.push(item(n.id, n.label, v, n.style));
  }
  let depth = 0, seen = 0;
  function visit(a: Item, level: number) {
    if (level > 64) throw Error('Hierarchy exceeds 64 levels');
    if (a.children.length) depth = Math.max(depth, level + 1);
    a.children = a.children.filter(b => {
      b.style = { ...a.style, ...b.style };
      if (groups.get(b.id) === b) { seen++; visit(b, level + 1); }
      a.value += b.value;
      return b.value > 0;
    }).sort((b, c) => c.value - b.value);
    if (!Number.isFinite(a.value)) throw Error('Hierarchy total exceeds numeric range');
  }
  visit(root, 0);
  if (seen !== groups.size) throw Error('Group cycle');
  return { root, depth };
}

// Insert a disk tangent to an exposed pair. Prefer the candidate nearest the
// centre. Keep a bounded active frontier and fall back to a free right edge.
function pack(a: Item) {
  if (!a.children.length) return;
  const disks = a.children;
  for (const d of disks) pack(d);
  disks.sort((b, c) => c.r - b.r);
  const gap = disks[0].r * 0.035;
  const frontier: [Item, Item][] = [];
  let right = disks[0].r;
  for (let i = 1; i < disks.length; i++) {
    if ((i & 15) === 0) checkBudget();
    const d = disks[i];
    d.x = right + gap + d.r;
    let best = d.x, index = -1;
    for (let j = 0; j < frontier.length; j++) {
      const [b, c] = frontier[j];
      const dx = c.x - b.x, dy = c.y - b.y, len = Math.hypot(dx, dy);
      const u = b.r + d.r + gap, v = c.r + d.r + gap;
      if (len > u + v || !len) continue;
      const along = (len + (u - v) * ((u + v) / len)) / 2;
      const off = u * Math.sqrt(Math.max(0, 1 - (along / u) ** 2));
      const x = b.x + dx / len * along - dy / len * off;
      const y = b.y + dy / len * along + dx / len * off;
      const dist = Math.hypot(x, y);
      if (dist >= best) continue;
      let clear = true;
      for (let k = i - 1; k >= 0; k--) {
        const p = disks[k];
        if (p === b || p === c) continue;
        const r = p.r + d.r + gap * 0.99;
        if (Math.abs(x - p.x) < r && (x - p.x) ** 2 + (y - p.y) ** 2 < r * r) { clear = false; break; }
      }
      if (clear) { index = j; best = dist; d.x = x; d.y = y; }
      else {
        // Close obstructed gaps. A later, smaller disk may use another pair.
        frontier.splice(j--, 1);
      }
    }
    if (index >= 0) {
      const [b, c] = frontier.splice(index, 1)[0];
      frontier.push([b, d], [d, c]);
    } else frontier.push([disks[i - 1], d], [d, disks[i - 1]]);
    if (frontier.length > 64) frontier.shift();
    right = Math.max(right, d.x + d.r);
  }
  // Enclose all children, then allow room above them for a group caption.
  let left = Infinity, top = Infinity, bottom = -Infinity;
  for (const d of disks) {
    left = Math.min(left, d.x - d.r);
    top = Math.min(top, d.y - d.r); bottom = Math.max(bottom, d.y + d.r);
  }
  for (const d of disks) {
    d.x -= (left + right) / 2; d.y -= (top + bottom) / 2;
    a.r = Math.max(a.r, Math.hypot(d.x, d.y) + d.r);
  }
  if (a.id) a.r *= 1.23;
}

export function hierarchy(doc: Doc, scene: Scene) {
  checkBudget();
  const { root, depth } = tree(doc);
  const kind = doc.meta.type;
  scene.width = kind === 'treemap' ? 864 : 704;
  scene.height = kind === 'treemap' ? 544 : 704;
  if (!root.value) return;
  function mark(a: Item, x: number, y: number, w: number, h: number): SceneNode {
    const branch = !!a.children.length;
    const n: SceneNode = { id: branch ? 'group:' + a.id : a.id, x, y, w, h, shape: 'box', style: a.style,
      lines: [], mark: { kind, branch, title: a.label + (a.desc ? ' | ' + a.desc : '') + ' · ' + displayValue(a) } };
    scene.nodes.push(n);
    return n;
  }
  function label(n: SceneNode, a: Item, available: number, height: number, x: number, y: number) {
    if (height < 18) return;
    const lines = fit(a.label, available - 6, height);
    if (!lines) return;
    n.lines = lines;
    if (!a.children.length && lines.length === 1 && height >= 40 && textWidth(String(a.value), 12) + 6 <= available) n.sub = [String(a.value)];
    n.mark!.label = [x, y];
  }
  /** Across the arc when that fits; along the radius when the wedge is narrow but deep. Truncate only if neither fits. */
  function placeWedgeLabel(n: SceneNode, a: Item, inner: number, outer: number, angle: number, next: number, mid: number) {
    const rMid = (inner + outer) / 2;
    const radial = outer - inner;
    const chord = 2 * rMid * Math.sin(Math.min(Math.PI, (next - angle) / 2));
    const across = Math.max(0, chord - 8);
    const along = Math.max(0, radial - 10);
    const full = textWidth(a.label, 14, true);
    // label() keeps 6px of padding, so the name fits across the arc only inside that.
    const cx = 320 + rMid * Math.cos(mid), cy = 320 + rMid * Math.sin(mid);
    const turn = () => { n.mark!.labelAngle = Math.cos(mid) < 0 ? mid + Math.PI : mid; };
    if (full <= across - 6) {
      label(n, a, across, radial >= 44 ? Math.min(radial - 4, 44) : 18, cx, cy);
      return;
    }
    if (full <= along && chord >= 16) {
      n.lines = [a.label];
      n.mark!.label = [cx, cy];
      if (!a.children.length && radial >= 44 && chord >= 36 && textWidth(String(a.value), 12) + 6 <= along) n.sub = [String(a.value)];
      turn();
      return;
    }
    if (along > across && chord >= 14) {
      const lines = fit(a.label, along, 18);
      if (!lines) return;
      n.lines = lines;
      n.mark!.label = [cx, cy];
      turn();
      return;
    }
    label(n, a, across, radial >= 40 ? 36 : 18, cx, cy);
  }
  if (kind === 'pack') {
    pack(root);
    const unit = 320 / root.r;
    function draw(a: Item, x: number, y: number) {
      const r = a.r * unit;
      const n = mark(a, x - r, y - r, 2 * r, 2 * r);
      n.shape = 'circle';
      if (a.children.length) labelGroup(n, a, r, unit);
      else labelLeaf(n, a, r);
      for (const b of a.children) draw(b, x + b.x * unit, y + b.y * unit);
    }
    for (const a of root.children) draw(a, 352 + a.x * unit, 352 + a.y * unit);
  } else if (kind === 'treemap') {
    // Binary partition at the prefix nearest half the weight, along the longer axis.
    function tile(items: Item[], x: number, y: number, w: number, h: number) {
      if (items.length === 1) {
        const a = items[0], n = mark(a, x, y, w, h);
        if (!a.children.length) return label(n, a, w, h, w / 2, h / 2);
        const head = h > 72 && w > widthOf(a) ? 26 : 0;
        if (head) label(n, a, w, head, w / 2, head / 2);
        tile(a.children, x, y + head, w, h - head);
        return;
      }
      const sum = items.reduce((total, a) => total + a.value, 0);
      let i = 1, prefix = items[0].value;
      while (i < items.length - 1 && prefix + items[i].value / 2 < sum / 2) prefix += items[i++].value;
      const split = prefix / sum;
      const dx = w >= h ? w * split : 0, dy = w >= h ? 0 : h * split;
      tile(items.slice(0, i), x, y, w >= h ? dx : w, w >= h ? h : dy);
      tile(items.slice(i), x + dx, y + dy, w - dx, h - dy);
    }
    tile(root.children, 32, 32, 800, 480);
  } else {
    // One ring width per level of the deepest branch. A shallower leaf stretches to the
    // same outer radius, so an extra nested level does not poke out of the circle.
    const OUTER = 320;
    const ring = depth ? 256 / depth : 256;
    function sectors(parent: Item, start: number, end: number, inner: number) {
      let angle = start;
      for (const a of parent.children) {
        const next = angle + (end - start) * (a.value / parent.value);
        const leaf = !a.children.length;
        const outer = leaf ? OUTER : Math.min(OUTER, inner + ring);
        const mid = (angle + next) / 2;
        const n = mark(a, 32, 32, 640, 640);
        n.mark!.sector = [inner, outer, angle, next];
        placeWedgeLabel(n, a, inner, outer, angle, next, mid);
        if (!leaf) sectors(a, angle, next, outer);
        angle = next;
      }
    }
    sectors(root, -Math.PI / 2, 1.5 * Math.PI, 64);
  }
  // Marks too small for even a shortened name are listed below the chart, largest first.
  // Groups are included: a circle that cannot carry its caption must still be named.
  const marks = scene.nodes.filter(n => n.mark);
  const unnamed = marks.filter(n => !n.lines.length);
  if (unnamed.length) {
    const list = unnamed.map(n => ({ title: listedTitle(n.mark!.title), value: listedValue(n.mark!.title) }))
      .sort((a, b) => b.value - a.value || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
    const shown = list.slice(0, MAX_LISTED);
    const summary = [`Too small to label (${list.length} of ${marks.length})`, ...shown.map(n => n.title + ' · ' + n.value)];
    if (list.length > shown.length) summary.push(`and ${list.length - shown.length} more`);
    for (const line of summary) scene.width = Math.max(scene.width, textWidth(line, 14, true) + 64);
    scene.nodes.push({ id: 'summary:top', x: 32, y: scene.height, w: scene.width - 64, h: summary.length * 20,
      shape: 'text', lines: summary });
    scene.height += summary.length * 20 + 24;
  }
}

const MAX_LISTED = 8;

/**
 * A label that fits `width`: as is, else on two lines when there is room, else cut short with an ellipsis.
 * Undefined when not even a few letters fit. The full name stays in the mark's title (tooltip).
 */
function fit(text: string, width: number, height: number): string[] | undefined {
  if (textWidth(text, 14, true) <= width) return [text];
  if (height >= 44) {
    const two = wrap(text, width, 14, true);
    if (two.length === 2 && two.every(l => textWidth(l, 14, true) <= width)) return two;
  }
  // Longest grapheme prefix whose ellipsis fits. Width is monotone in the prefix, so this matches
  // dropping one cluster at a time without re-measuring a 40k label once per character.
  const parts = graphemes(text);
  let lo = 0, hi = parts.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const cut = parts.slice(0, mid).join('');
    if (textWidth(cut.trimEnd() + '…', 14, true) <= width) lo = mid;
    else hi = mid - 1;
  }
  const cut = parts.slice(0, lo).join('');
  return cut.length >= 3 && cut.length < text.length ? [cut.trimEnd() + '…'] : undefined;
}

/** Leaf values are already short decimals. A group's sum (0.1 + 0.2) is not. */
function displayValue(a: Item): string {
  if (!a.children.length) return String(a.value);
  return String(Math.round(a.value * 1e10) / 1e10);
}

function widthOf(a: Item) { return textWidth(a.label, 14, true) + 8; }

/** Chord length `dy` px from the centre of a circle of radius `r`. */
function chord(r: number, dy: number) { return 2 * Math.sqrt(Math.max(0, r * r - dy * dy)); }

function listedTitle(title: string): string {
  const i = title.lastIndexOf(' · ');
  return splitLabel(i < 0 ? title : title.slice(0, i)).title;
}
function listedValue(title: string): number {
  const i = title.lastIndexOf(' · ');
  const v = i < 0 ? NaN : Number(title.slice(i + 3));
  return Number.isFinite(v) ? v : 0;
}

/**
 * Group caption in the free cap above the child disks. The old slot was a fixed
 * fraction of the radius, so a circle with a clear gap (the small group at the
 * top of a pack) still dropped a short name. Anything that cannot fit is left
 * blank for the footer.
 */
function labelGroup(n: SceneNode, a: Item, r: number, unit: number) {
  let cap = r * 2;
  for (const b of a.children) cap = Math.min(cap, r + (b.y - b.r) * unit);
  if (cap < 24) return;
  const cy = Math.min(Math.max(12, cap / 2), cap - 12);
  const width = chord(r, Math.abs(r - cy)) - 6;
  const lines = fit(a.label, Math.max(0, width), cap >= 44 ? 44 : 20);
  if (!lines) return;
  n.lines = lines;
  n.mark!.label = [r, cy];
}

/** Break one word so both pieces fit `width`. A hyphen marks the break when it fits. Splits fall on grapheme boundaries. */
function splitWord(word: string, width: number): [string, string] | undefined {
  // Both pieces have to fit a circle's chord. Past this, no split can, and scanning the word is quadratic.
  if (word.length > 400) return undefined;
  const g = graphemes(word);
  if (g.length < 4 || g.length > 180) return undefined;
  let best: [string, string] | undefined, imbalance = Infinity;
  const consider = (i: number, hyphen: boolean) => {
    const left = g.slice(0, i).join('') + (hyphen ? '-' : '');
    const right = g.slice(i).join('');
    const delta = Math.abs((hyphen ? i + 1 : i) - (g.length - i));
    if (textWidth(left, 14, true) > width || textWidth(right, 14, true) > width || delta >= imbalance) return;
    imbalance = delta;
    best = [left, right];
  };
  for (let i = 2; i <= g.length - 2; i++) consider(i, true);
  if (!best) for (let i = 2; i <= g.length - 2; i++) consider(i, false);
  return best;
}

/**
 * Leaf label inside a circle. Use the chord at the text, not a narrower band
 * reserved for a value that may not fit, and wrap a long single word onto two
 * lines when the diameter can hold them.
 */
function labelLeaf(n: SceneNode, a: Item, r: number) {
  const name = a.label, value = String(a.value), pad = 4;
  const fits = (text: string, width: number, size = 14, bold = true) => width >= 8 && textWidth(text, size, bold) <= width;
  const put = (lines: string[], sub?: string[]) => {
    n.lines = lines;
    if (sub) n.sub = sub;
    n.mark!.label = [r, r];
  };
  // The renderer lifts the title 9px and drops the value 10px, so both must fit those chords.
  if (fits(name, chord(r, 16) - pad) && fits(value, chord(r, 18) - pad, 12, false)) { put([name], [value]); return; }
  // A single line uses nearly the full diameter. Glyphs sit inside the stroke.
  if (fits(name, chord(r, 7) - 2)) { put([name]); return; }
  const two = chord(r, 12) - pad;
  if (r >= 22 && two >= 16) {
    const wrapped = wrap(name, two, 14, true);
    let lines = wrapped.length >= 2 ? wrapped.slice(0, 2) : undefined;
    if (!lines || lines.some(l => !fits(l, two))) lines = name.includes(' ') ? undefined : splitWord(name, two);
    if (lines && lines.length === 2 && lines.every(l => fits(l, two))) { put(lines); return; }
  }
  const cut = fit(name, Math.max(0, chord(r, 8) - pad), 18);
  if (cut) put(cut);
}
