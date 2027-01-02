// `type: chart`: line, step and bar plots, and stat cards. Layout places every mark; the renderer only draws.
import type { Doc, Node } from '@scribex/core';
import type { PlotMark, Scene, SceneNode } from './types.ts';
import { categories, chartProblems, markOf, numbers } from './chartcheck.ts';
import { splitLabel, textWidth, wrap } from './measure.ts';

const M = 32;             // outer margin
const TICK = 12;          // tick and axis label size
const END = 12.5;         // line-end label size
const PH = 240;           // series plot height
const BAR = { h: 26, pitch: 44, size: 13, plot: 480 };
const CARD = { w: 248, gap: 16, pad: 18, value: 40 };

/** A round number: 0.1234567000001 → 0.1234567. */
export const fmt = (v: number) => String(Number(v.toPrecision(10))).replace(/^-/, '−');
/** `42` with a unit: `42%`, `42 ms`. */
export const withUnit = (v: string, unit?: string) => !unit ? v : unit === '%' ? v + '%' : v + ' ' + unit;

/** `y: ms 0..300` as its unit and an optional fixed range. */
function axisOf(doc: Doc) {
  const raw = doc.meta.y ?? '';
  const r = /(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/.exec(raw);
  const unit = raw.replace(r?.[0] ?? '', '').trim() || undefined;
  return { unit, range: r ? [Number(r[1]), Number(r[2])] as [number, number] : undefined };
}

/** Ticks on 1, 2, 2.5 or 5 times a power of ten that cover [lo, hi] in about `n` steps. */
function nice(lo: number, hi: number, n = 4) {
  if (lo === hi) { hi = lo === 0 ? 1 : lo + Math.abs(lo); if (lo > 0) lo = 0; }
  const raw = (hi - lo) / n, m = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * m).find(k => k >= raw * (1 - 1e-9))!;
  const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** The value domain: from zero unless the values sit far from it, or the range `y:` fixes. */
function domain(values: number[], range: [number, number] | undefined, zero: boolean) {
  if (range) { const t = nice(range[0], range[1]); return { ticks: t.filter(v => v >= range[0] - 1e-9 && v <= range[1] + 1e-9), lo: range[0], hi: range[1] }; }
  let lo = Math.min(...values), hi = Math.max(...values);
  if (zero || lo > 0 && lo < hi * 0.6) lo = Math.min(lo, 0);
  if (zero || hi < 0 && hi > lo * 0.6) hi = Math.max(hi, 0);
  const ticks = nice(lo, hi);
  return { ticks, lo: ticks[0], hi: ticks[ticks.length - 1] };
}

const titleOf = (n: Node) => splitLabel(n.label).title;

export function plotChart(doc: Doc, scene: Scene, compare?: Doc) {
  const problem = chartProblems(doc)[0];
  if (problem) throw Error(problem.message);
  const nodes = [...doc.nodes.values()];
  if (!nodes.length) return;
  const kinds = new Set(nodes.map(markOf));
  if (kinds.has('stat')) cards(nodes, scene);
  else if (kinds.has('bar')) bars(doc, nodes, scene, compare);
  else series(doc, nodes, scene, compare);
}

function series(doc: Doc, nodes: Node[], scene: Scene, compare?: Doc) {
  const { unit, range } = axisOf(doc);
  const lines = nodes.filter(n => ['line', 'step'].includes(markOf(n)));
  const rules = nodes.filter(n => markOf(n) === 'rule');
  const notes = nodes.filter(n => markOf(n) === 'note');
  const data = new Map(lines.map(n => [n.id, numbers(n.style!.values)!]));
  const xs = categories(doc);
  const count = Math.max(xs.length, ...[...data.values()].map(v => v.length), 1);
  const cat = (i: number) => xs[i] ?? String(i + 1);
  const all = [...data.values()].flat().concat(rules.map(r => Number(r.style!.value)));
  const { ticks, lo, hi } = domain(all.length ? all : [0, 1], range, false);
  const tickLabel = (v: number, i: number) => i === ticks.length - 1 ? withUnit(fmt(v), unit) : fmt(v);
  const left = M + Math.ceil(Math.max(...ticks.map((v, i) => textWidth(tickLabel(v, i), TICK)))) + 10;
  const PW = Math.min(880, Math.max(480, 72 * (count - 1)));
  const top = notes.length ? 48 : 20;
  const X = (i: number) => count === 1 ? PW / 2 : i * PW / (count - 1);
  const Y = (v: number) => (1 - (v - lo) / (hi - lo)) * PH;
  // x labels: every k-th when they would touch
  const widest = Math.max(...Array.from({ length: count }, (_, i) => textWidth(cat(i), TICK)));
  const every = Math.max(1, Math.ceil((widest + 10) / Math.max(1, X(1) - X(0) || PW)));
  const shown = Array.from({ length: count }, (_, i) => i).filter(i => i % every === 0);
  if (shown.at(-1) !== count - 1) { if (X(count - 1) - X(shown.at(-1)!) < widest + 10) shown.pop(); shown.push(count - 1); }
  const cats = shown.map(i => ({ at: X(i), label: cat(i) }));
  const base = { x: left, y: top, w: PW, h: PH, lines: [] as string[] };
  scene.nodes.push({ ...base, id: 'plot:grid', shape: 'text', plot: { kind: 'grid', across: false, w: PW, h: PH, zero: Y(Math.max(lo, Math.min(hi, 0))),
    ticks: ticks.map((v, i) => ({ at: Y(v), label: tickLabel(v, i) })), cats } });

  for (const r of rules) {
    const v = Number(r.style!.value);
    scene.nodes.push({ ...base, id: r.id, shape: 'text', lines: [titleOf(r)], style: r.style,
      plot: { kind: 'rule', y: Y(v), w: PW, text: `${titleOf(r)} · ${withUnit(fmt(v), unit)}`, critical: r.style?.role === 'error' } });
  }
  for (const n of notes) {
    const i = xs.length ? xs.indexOf(n.style!.at!) : Number(n.style!.at) - 1;
    const x = X(i), w = Math.ceil(textWidth(titleOf(n), 12)) + 18;
    const cardX = x + 8 + w > PW + 100 ? -8 - w : 8;
    scene.nodes.push({ ...base, id: n.id, shape: 'text', lines: [titleOf(n)], style: n.style, plot: { kind: 'note', x, h: PH, text: titleOf(n), cardX, cardW: w } });
  }
  // line ends: labelled with the last value and the name, spread 18px apart so they never touch
  const ends = lines.map(n => { const v = data.get(n.id)!; return { id: n.id, y: Y(v[v.length - 1]), ly: Y(v[v.length - 1]) }; }).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + 18);
  const over = (ends.at(-1)?.ly ?? 0) - PH;
  if (over > 0) for (const e of ends) e.ly -= over;
  for (let i = ends.length - 2; i >= 0; i--) ends[i].ly = Math.min(ends[i].ly, ends[i + 1].ly - 18);
  let right = 0;
  lines.forEach((n, index) => {
    const v = data.get(n.id)!, step = markOf(n) === 'step', name = titleOf(n);
    const path = (vs: number[]) => vs.map((y, i) => i === 0 ? `M${r1(X(0))} ${r1(Y(y))}` : step ? `H${r1(X(i))}V${r1(Y(y))}` : `L${r1(X(i))} ${r1(Y(y))}`).join('');
    const old = compare?.nodes.get(n.id);
    const before = old && markOf(old) === markOf(n) ? numbers(old.style?.values) : undefined;
    const last = v.length - 1, value = withUnit(fmt(v[last]), unit);
    const ly = ends.find(e => e.id === n.id)!.ly;
    right = Math.max(right, textWidth(value, END, true) + textWidth(' ' + name, END));
    scene.nodes.push({ ...base, id: n.id, shape: 'text', lines: [name], style: n.style, plot: {
      kind: step ? 'step' : 'line', color: index % 8, d: path(v),
      was: before && before.join() !== v.join() && before.every(y => y >= lo && y <= hi) ? path(before.slice(0, count)) : undefined,
      points: v.map((y, i) => ({ x: X(i), y: Y(y), tip: `${name} · ${cat(i)} · ${withUnit(fmt(y), unit)}`, dot: i === last || step && i > 0 && y !== v[i - 1] })),
      end: { x: X(last), y: Y(v[last]), ly, value, name } } });
  });
  scene.width = Math.max(scene.width, left + PW + 14 + Math.ceil(right) + M);
  scene.height = top + PH + 30 + M - 8;
}

function bars(doc: Doc, nodes: Node[], scene: Scene, compare?: Doc) {
  const { unit, range } = axisOf(doc);
  const rows = nodes.filter(n => markOf(n) === 'bar');
  const rules = nodes.filter(n => markOf(n) === 'rule');
  const val = (n: Node) => Number(n.style!.value);
  const { ticks, lo, hi } = domain(rows.map(val).concat(rules.map(val)), range, true);
  const names = Math.ceil(Math.max(...rows.map(n => textWidth(titleOf(n), BAR.size, true)))) + 14;
  // a negative bar's value sits past its left end, so the names move left by the widest such value
  const room = Math.max(0, ...rows.filter(n => val(n) < 0).map(n => textWidth(withUnit(fmt(val(n)), unit), BAR.size, true) + 12));
  const labelW = names + Math.ceil(room);
  const PW = BAR.plot, X = (v: number) => (v - lo) / (hi - lo) * PW, zero = X(Math.max(lo, Math.min(hi, 0)));
  const top = rules.length ? 30 : 16, height = rows.length * BAR.pitch;
  const lit = rows.some(n => n.style?.highlight);
  // against a compared version, what changed keeps its colour and the rest goes grey, as highlight does
  const same = (n: Node) => { const o = compare?.nodes.get(n.id); return !!o && markOf(o) === 'bar' && Number(o.style?.value) === val(n); };
  const muted = (n: Node) => lit ? !n.style?.highlight : !!compare && same(n);
  const tickLabel = (v: number, i: number) => i === ticks.length - 1 ? withUnit(fmt(v), unit) : fmt(v);
  scene.nodes.push({ id: 'plot:grid', shape: 'text', lines: [], x: M + labelW, y: top, w: PW, h: height, plot: { kind: 'grid', across: true, w: PW, h: height, zero,
    ticks: ticks.map((v, i) => ({ at: X(v), label: tickLabel(v, i) })), cats: [] } });
  let right = 0;
  rows.forEach((n, i) => {
    const v = val(n), len = X(Math.max(lo, Math.min(hi, v))) - zero;
    const old = compare?.nodes.get(n.id);
    const before = old && markOf(old) === 'bar' ? Number(old.style?.value) : undefined;
    const value = withUnit(fmt(v), unit);
    let was: { at: number; text: string } | undefined;
    if (compare && !old) was = { at: NaN, text: 'new' };
    else if (before !== undefined && Number.isFinite(before) && before !== v)
      was = { at: X(Math.max(lo, Math.min(hi, before))), text: `${v > before ? '+' : '−'}${withUnit(fmt(Math.abs(v - before)), unit)} from ${withUnit(fmt(before), unit)}` };
    const end = Math.max(zero + Math.max(0, len), was && Number.isFinite(was.at) ? was.at : 0);
    const valueX = len < 0 ? zero + len - 8 : end + 8;
    right = Math.max(right, valueX + textWidth(value, BAR.size, true) + (was ? textWidth('  ' + was.text, BAR.size) : 0) - PW);
    scene.nodes.push({ id: n.id, shape: 'text', lines: [titleOf(n)], style: n.style, x: M, y: top + i * BAR.pitch + (BAR.pitch - BAR.h) / 2, w: labelW + PW, h: BAR.h,
      plot: { kind: 'bar', color: 0, dim: muted(n), zero, len, bh: BAR.h, label: titleOf(n), nameX: names - 12, labelW, value, valueX, was } });
  });
  for (const r of rules) {
    const v = val(r);
    scene.nodes.push({ id: r.id, shape: 'text', lines: [titleOf(r)], style: r.style, x: M + labelW, y: top, w: PW, h: height,
      plot: { kind: 'rule', y: X(v), w: height, text: `${titleOf(r)} · ${withUnit(fmt(v), unit)}`, critical: r.style?.role === 'error', vertical: true } });
  }
  scene.width = Math.max(scene.width, M + labelW + PW + Math.max(24, Math.ceil(right) + 8) + M);
  scene.height = top + height + 30 + M - 8;
}

function cards(nodes: Node[], scene: Scene) {
  const cols = Math.min(3, nodes.length);
  const inner = (w: number) => w - 2 * CARD.pad;
  const made = nodes.map(n => {
    const s = n.style!, { title, desc } = splitLabel(n.label);
    const v = Number(s.value), value = fmt(v), unit = s.unit;
    const valueW = textWidth(value, CARD.value, true) + (unit ? textWidth((unit === '%' ? '' : ' ') + unit, 20) + 2 : 0);
    const w = Math.max(CARD.w, Math.ceil(valueW) + 2 * CARD.pad);
    let delta: Extract<PlotMark, { kind: 'stat' }>['delta'];
    if (s.was !== undefined) {
      const was = Number(s.was), d = v - was, dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
      const good = s.better && dir !== 'flat' ? s.better === dir : undefined;
      const text = dir === 'flat' ? `no change from ${withUnit(fmt(was), unit)}`
        : `${d > 0 ? '+' : '−'}${withUnit(fmt(Math.abs(d)), unit)} from ${withUnit(fmt(was), unit)}${good === undefined ? '' : good ? ' · better' : ' · worse'}`;
      delta = { dir, good, text };
    }
    const sv = numbers(s.values);
    let spark: { d: string; end: [number, number] } | undefined;
    if (sv) {
      const mn = Math.min(...sv), mx = Math.max(...sv), W = inner(w) - 6, H = 30;
      const P = sv.map((y, i) => [i * W / (sv.length - 1), mx === mn ? H / 2 : H - 3 - (y - mn) / (mx - mn) * (H - 6)] as [number, number]);
      spark = { d: P.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join(''), end: P[P.length - 1] };
    }
    const of = s.of !== undefined ? Number(s.of) : undefined;
    const meter = of ? { fill: Math.max(0, Math.min(1, v / of)), text: `${withUnit(value, unit)} of ${withUnit(fmt(of), unit)}` } : undefined;
    const lines = desc ? wrap(desc, inner(w), 12) : [];
    // a fixed vertical rhythm: label, value, change, sparkline or meter, description
    const rows = { label: 30, value: 80, delta: delta ? 106 : 80, extra: 0, desc: 0 };
    rows.extra = rows.delta + (spark || meter ? 16 : 0);
    const afterExtra = rows.extra + (spark ? 30 : meter ? 28 : 0);
    rows.desc = afterExtra + 24;
    const h = (lines.length ? rows.desc + (lines.length - 1) * 16 : afterExtra) + 22;
    return { n, w, h, plot: { kind: 'stat', label: title, value, unit, valueW, desc: lines, delta, spark, meter, rows } as PlotMark };
  });
  const colW = Math.max(...made.map(c => c.w));
  let y = 16;
  for (let r = 0; r * cols < made.length; r++) {
    const row = made.slice(r * cols, r * cols + cols), h = Math.max(...row.map(c => c.h));
    row.forEach((c, i) => scene.nodes.push({ id: c.n.id, shape: 'text', lines: [splitLabel(c.n.label).title], style: c.n.style,
      x: M + i * (colW + CARD.gap), y, w: colW, h, plot: c.plot }));
    y += h + CARD.gap;
  }
  scene.width = Math.max(scene.width, 2 * M + cols * colW + (cols - 1) * CARD.gap);
  scene.height = y - CARD.gap + M;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
