// Charts for the benchmark pages, drawn as static SVG from the same Markdown tables the pages print,
// so a regenerated doc redraws its own charts. Each chart keeps its table one click away.
//
// Color: Scribex is violet and up to three other series take orange, aqua and grey. That set passes the
// all-pairs color-vision checks on the site's dark surface, and every series also has its own marker shape
// and a legend entry, so no reading depends on color alone.

export type Shape = 'circle' | 'square' | 'diamond' | 'triangle';
export interface Series { name: string; color: string; shape: Shape }

const INK = '#f7f7ff', MUTED = '#aaaabc', GRID = '#282833', SURFACE = '#0e0e16';
export const SCRIBEX: Series = { name: 'Scribex', color: '#9887ef', shape: 'circle' };
const ORANGE = '#e76624', AQUA = '#00a888', GREY = '#8a8a99';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number) => v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
const tick = (v: number) => v >= 1e6 ? v / 1e6 + 'M' : v >= 1e4 ? v / 1e3 + 'k' : v.toLocaleString('en-US');

function marker(shape: Shape, x: number, y: number, r: number, color: string, ring = true) {
  const s = ring ? ` stroke="${SURFACE}" stroke-width="2"` : '';
  if (shape === 'circle') return `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"${s}/>`;
  if (shape === 'square') return `<rect x="${x - r * .9}" y="${y - r * .9}" width="${r * 1.8}" height="${r * 1.8}" rx="1.5" fill="${color}"${s}/>`;
  if (shape === 'diamond') return `<path d="M${x} ${y - r * 1.2}L${x + r * 1.2} ${y}L${x} ${y + r * 1.2}L${x - r * 1.2} ${y}Z" fill="${color}"${s}/>`;
  return `<path d="M${x} ${y - r * 1.15}L${x + r * 1.1} ${y + r * .85}L${x - r * 1.1} ${y + r * .85}Z" fill="${color}"${s}/>`;
}

function legend(series: Series[]) {
  return `<div class="legend">${series.map(s => `<span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">${marker(s.shape, 7, 7, 5, s.color, false)}</svg>${esc(s.name)}</span>`).join('')}</div>`;
}

interface Scale { at(v: number): number; ticks: number[] }
function scale(lo: number, hi: number, x0: number, x1: number, log: boolean): Scale {
  if (log) {
    const a = Math.floor(Math.log10(Math.max(lo, 1e-9))), b = Math.ceil(Math.log10(hi));
    const ticks: number[] = [];
    for (let e = a; e <= b; e++) for (const m of b - a <= 2 ? [1, 2, 5] : [1]) if (m * 10 ** e <= 10 ** b) ticks.push(m * 10 ** e);
    return { at: v => x0 + (Math.log10(v) - a) / (b - a || 1) * (x1 - x0), ticks };
  }
  const raw = (hi - lo) / 5, mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const top = Math.ceil(hi / step) * step, ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return { at: v => x0 + v / (top || 1) * (x1 - x0), ticks };
}

const W = 880, LABEL = 168, RIGHT = 56;

function frame(title: string, note: string, series: Series[], svg: string, h: number) {
  return `<figure class="chart"><figcaption><strong>${esc(title)}</strong><span>${esc(note)}</span></figcaption>${series.length > 1 ? legend(series) : ''}
<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(title)}" font-family="Geist,Arial,sans-serif">${svg}</svg></figure>`;
}

function axis(sc: Scale, y0: number, y1: number, unit: string) {
  return sc.ticks.map(t => `<line x1="${sc.at(t)}" x2="${sc.at(t)}" y1="${y0}" y2="${y1}" stroke="${GRID}"/><text x="${sc.at(t)}" y="${y0 - 8}" text-anchor="middle" font-size="12" fill="${MUTED}">${tick(t)}${t === sc.ticks[sc.ticks.length - 1] && unit ? ' ' + esc(unit) : ''}</text>`).join('');
}

/** One row per item, one marker per series on a shared axis, joined by a faint line so the spread reads at a glance. */
export function dotPlot(o: { title: string; note: string; series: Series[]; rows: { label: string; values: (number | undefined)[] }[]; log?: boolean; unit?: string }) {
  const all = o.rows.flatMap(r => r.values).filter((v): v is number => v !== undefined && v > (o.log ? 0 : -Infinity));
  const sc = scale(Math.min(...all), Math.max(...all), LABEL, W - RIGHT, !!o.log);
  const ROW = 28, top = 34, h = top + o.rows.length * ROW + 6;
  let s = axis(sc, top - 4, h - 6, o.unit ?? '');
  o.rows.forEach((r, i) => {
    const y = top + i * ROW + ROW / 2, xs = r.values.map(v => v === undefined || (o.log && v <= 0) ? undefined : sc.at(v));
    const have = xs.filter((x): x is number => x !== undefined);
    const tip = `${r.label}: ` + o.series.map((se, j) => `${se.name} ${r.values[j] === undefined ? 'n/a' : num(r.values[j]!)}`).join(', ');
    s += `<g class="row"><title>${esc(tip)}</title><rect x="0" y="${y - ROW / 2}" width="${W}" height="${ROW}" fill="transparent"/>`;
    s += `<text x="${LABEL - 14}" y="${y + 4}" text-anchor="end" font-size="13" fill="${INK}">${esc(r.label)}</text>`;
    if (have.length > 1) s += `<line class="guide" x1="${Math.min(...have)}" x2="${Math.max(...have)}" y1="${y}" y2="${y}" stroke="#3a3a4a" stroke-width="2"/>`;
    // Scribex last, so it sits on top where markers overlap
    o.series.map((se, j) => [se, xs[j]] as const).reverse().forEach(([se, x]) => { if (x !== undefined) s += marker(se.shape, x, y, 5.5, se.color); });
    s += '</g>';
  });
  return frame(o.title, o.note, o.series, s, h);
}

/** Horizontal bars in labelled groups; each bar names its series and carries its value at the end. */
export function barChart(o: { title: string; note: string; series: Series[]; groups: { label: string; bars: { series: number; value: number }[] }[]; unit?: string; format?: (v: number) => string }) {
  const max = Math.max(...o.groups.flatMap(g => g.bars.map(b => b.value)));
  const sc = scale(0, max, LABEL, W - RIGHT - 30, false);
  const BAR = 16, GAP = 4, HEAD = o.groups.length > 1 ? 24 : 4, top = 34;
  let y = top, body = '';
  for (const g of o.groups) {
    if (o.groups.length > 1) body += `<text x="0" y="${y + 16}" font-size="13" font-weight="600" fill="${INK}">${esc(g.label)}</text>`;
    y += HEAD;
    for (const b of g.bars) {
      const se = o.series[b.series], x1 = sc.at(b.value), w = Math.max(0, x1 - LABEL), r = Math.min(4, w / 2, BAR / 2);
      const text = (o.format ?? num)(b.value) + (o.unit ? ' ' + o.unit : '');
      body += `<g class="row"><title>${esc(`${o.groups.length > 1 ? g.label + ' · ' : ''}${se.name}: ${text}`)}</title><rect x="0" y="${y - GAP / 2}" width="${W}" height="${BAR + GAP}" fill="transparent"/>`;
      body += `<text x="${LABEL - 14}" y="${y + 12}" text-anchor="end" font-size="13" fill="${MUTED}">${esc(se.name)}</text>`;
      body += `<path d="M${LABEL} ${y}H${LABEL + w - r}Q${LABEL + w} ${y} ${LABEL + w} ${y + r}V${y + BAR - r}Q${LABEL + w} ${y + BAR} ${LABEL + w - r} ${y + BAR}H${LABEL}Z" fill="${se.color}"/>`;
      body += `<text x="${x1 + 8}" y="${y + 12}" font-size="13" fill="${INK}">${esc(text)}</text></g>`;
      y += BAR + GAP;
    }
    y += 10;
  }
  // every bar is named where it is drawn, so no legend
  return frame(o.title, o.note, [], axis(sc, top - 4, y - 8, '') + body, y);
}

// ---- figures for the benchmark tables ----

const value = (cell: string) => { const n = parseFloat(cell.replace(/[*,]/g, '')); return Number.isFinite(n) ? n : undefined; };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const ENGINES: [string, Series][] = [
  ['dgm', SCRIBEX], ['elk', { name: 'ELK', color: ORANGE, shape: 'square' }],
  ['elk-tuned', { name: 'ELK tuned', color: AQUA, shape: 'diamond' }], ['dagre', { name: 'dagre', color: GREY, shape: 'triangle' }],
];
const ARMS: [RegExp, Series][] = [
  [/^(tools|query tool)$/, { name: 'Scribex query tool', color: SCRIBEX.color, shape: 'circle' }],
  [/^(dgm|dgm source)$/, { name: 'Scribex source', color: AQUA, shape: 'diamond' }],
  [/^mermaid$/i, { name: 'Mermaid', color: ORANGE, shape: 'square' }],
  [/^(prose|reading arms)$/, { name: 'Prose', color: GREY, shape: 'triangle' }],
];

/** Charts to show in place of a table, or undefined to leave the table as it is. */
export function figureFor(file: string, head: string[], rows: string[][]): string | undefined {
  const col = (name: string) => head.findIndex(h => h.toLowerCase() === name.toLowerCase());
  const body = rows.filter(r => !r[0].startsWith('**'));

  if (file === 'bench.md' && col('engine') >= 0 && col('case') === 0) {
    const series = ENGINES.map(e => e[1]);
    const cases = [...new Set(body.map(r => r[0].replace(/ \(no groups\)$/, '')))];
    const pick = (c: string, metric: number) => ENGINES.map(([id]) => {
      const r = body.find(r => r[0].replace(/ \(no groups\)$/, '') === c && r[col('engine')].replace(/\*/g, '') === id);
      return r ? value(r[metric]) : undefined;
    });
    if (col('ms') >= 0 && col('score') >= 0) {
      return dotPlot({ title: 'Layout quality by case', note: 'Score out of 100, higher is better.', series, rows: cases.map(c => ({ label: c, values: pick(c, col('score')) })) })
        + dotPlot({ title: 'Layout time by case', note: 'Milliseconds on a log scale, lower is better. ELK tuned was skipped at 1,000 nodes.', series, log: true, unit: 'ms', rows: cases.map(c => ({ label: c, values: pick(c, col('ms')) })) });
    }
    return undefined;
  }
  if (file === 'bench.md' && col('engine') === 0 && col('mean score') >= 0) {
    const series = ENGINES.map(e => e[1]), bars = (c: number) => body.map(r => ({ series: ENGINES.findIndex(e => e[0] === r[0]), value: value(r[c])! })).filter(b => b.series >= 0);
    return `<div class="charts">${barChart({ title: 'Mean quality score', note: 'Higher is better.', series, groups: [{ label: '', bars: bars(col('mean score')) }] })}
${barChart({ title: 'Mean layout time', note: 'Lower is better.', series, unit: 'ms', groups: [{ label: '', bars: bars(col('mean ms')) }] })}</div>`;
  }
  if (file === 'tokens.md' && col('Mermaid / dgm') >= 0) {
    const series = [{ ...SCRIBEX, name: 'Scribex source' }, { name: 'Mermaid', color: ORANGE, shape: 'square' as Shape }, { name: 'Excalidraw', color: AQUA, shape: 'diamond' as Shape }];
    return dotPlot({ title: 'Tokens to read each diagram', note: 'Log scale, fewer is better. Each gridline is ten times the last.', series, log: true, unit: 'tokens',
      rows: body.map(r => ({ label: r[0], values: [value(r[col('dgm source')]), value(r[col('Mermaid')]), value(r[col('Excalidraw')])] })) });
  }
  if (file === 'tokens.md' && col('dgm patch') >= 0) {
    const series = [{ ...SCRIBEX, name: 'Scribex patch' }, { name: 'Mermaid, changed lines only', color: ORANGE, shape: 'square' as Shape }, { name: 'Excalidraw, changed elements', color: AQUA, shape: 'diamond' as Shape }];
    const edits = [...new Set(body.map(r => r[col('edit')]))];
    const med = (edit: string, c: number) => median(body.filter(r => r[col('edit')] === edit).map(r => value(r[c])!).filter(v => v !== undefined));
    return dotPlot({ title: 'Tokens to write each kind of edit', note: 'Median across the 11 diagrams, log scale, fewer is better. Each side’s smallest edit form is shown.', series, log: true, unit: 'tokens',
      rows: edits.map(e => ({ label: e, values: [med(e, col('dgm patch')), med(e, col('Mermaid lines')), med(e, col('Excalidraw changed'))] })) });
  }
  if (file.startsWith('structure-bench') && col('Services') === 0 && col('Arm') >= 0) {
    const time = [col('Mean time'), col('Time')].find(c => c >= 0) ?? -1;
    const tokens = [col('Mean session tokens'), col('Session tokens'), col('Tokens above baseline')].find(c => c >= 0) ?? -1;
    if (time < 0) return undefined;
    const set = col('Set');
    const latest = set >= 0 ? body[body.length - 1]?.[set] : undefined;
    const rows = latest === undefined ? body : body.filter(r => r[set] === latest);
    const from = latest ? ` ${latest}.` : '';
    const series = ARMS.map(a => a[1]);
    const groups = (c: number, parse: (s: string) => number | undefined) => [...new Set(rows.map(r => r[0]))].map(size => ({
      label: size + ' services',
      bars: rows.filter(r => r[0] === size).map(r => ({ series: ARMS.findIndex(a => a[0].test(r[col('Arm')])), value: parse(r[c]) }))
        .filter((b): b is { series: number; value: number } => b.series >= 0 && b.value !== undefined).sort((a, b) => a.series - b.series),
    }));
    const k = (s: string) => /k$/.test(s.trim()) ? value(s)! * 1000 : value(s);
    const used = ARMS.map((_, i) => i).filter(i => groups(time, value).some(g => g.bars.some(b => b.series === i)));
    const remap = (gs: ReturnType<typeof groups>) => gs.map(g => ({ ...g, bars: g.bars.map(b => ({ ...b, series: used.indexOf(b.series) })) }));
    const shown = used.map(i => series[i]);
    const base = col('Tokens above baseline') >= 0;
    return `<div class="charts">${barChart({ title: col('Mean time') >= 0 ? 'Mean time per session' : 'Time per session', note: `Seconds, lower is better.${from}`, series: shown, unit: 's', groups: remap(groups(time, value)) })}
${tokens >= 0 ? barChart({ title: base ? 'Tokens above the 12-service baseline' : col('Mean session tokens') >= 0 ? 'Mean tokens per session' : 'Tokens per session', note: `Lower is better.${from}`, series: shown, groups: remap(groups(tokens, k)), format: v => v >= 1000 ? Math.round(v / 1000) + 'k' : String(v) }) : ''}</div>`;
  }
  return undefined;
}

export const chartStyles = `.chart{margin:28px 0 0;padding:18px 20px 12px;border:1px solid var(--rule);border-radius:12px;background:#0b0c13}
.chart figcaption{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}.chart figcaption strong{color:var(--ink);font-size:16px}
.chart figcaption span{color:var(--muted);font-size:13.5px}.chart>svg{display:block;width:100%;height:auto;margin-top:8px}
.chart .legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:12px;font-size:13px;color:var(--ink)}
.chart .legend span{display:inline-flex;align-items:center;gap:7px}
.chart .row:hover rect[fill=transparent]{fill:#ffffff08}.chart .row:hover .guide{stroke:#6a6a80}
.chart{overflow-x:auto}.chart>svg{min-width:620px}
.doc details.data{margin-top:12px}.doc details.data summary{cursor:pointer;color:var(--muted);font-size:14px}`;
