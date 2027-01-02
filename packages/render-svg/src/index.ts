import type { Scene, SceneEdge, SceneGroup, SceneNode } from '@scribex/layout';

const FAMILY = "Geist, Helvetica, Arial, 'Liberation Sans', sans-serif";
const LH = 20, FS = 14, SFS = 12, SLH = 16, SGAP = 3, LFS = 11, LLH = 14, BASE = 0.35;
/** Must match NOTE in @scribex/layout's measure.ts (a test checks). */
export const NOTE = { size: 12.5, lineHeight: 17, padX: 12, padY: 8, accent: 3 };

export type RoleName = 'external' | 'infra' | 'compute' | 'storage' | 'api' | 'error';
export interface Theme {
  bg: string; text: string; sub: string; edge: string; labelBg: string; labelText: string; groupText: string;
  roles: Record<RoleName, { fill: string; stroke: string }>;
  /** sticky notes and sequence frames: annotation, not architecture, so outside the role palette */
  note: { fill: string; stroke: string; text: string };
  frame: { fill: string; stroke: string };
  /** `type: chart`: eight series hues in a fixed order, then the plot's hairlines, muted bars, status icons and cards */
  chart?: { series: string[]; grid: string; axis: string; muted: string; good: string; bad: string; card: string };
}
/** Design tokens: docs/DESIGN.md. Colour encodes responsibility, never decoration. */
export const THEMES: Record<string, Theme> = {
  light: {
    bg: '#FFFFFF', text: '#18181B', sub: '#52525B', edge: '#71717A', labelBg: '#FFFFFF', labelText: '#52525B', groupText: '#52525B',
    roles: {
      external: { fill: '#F4F4F5', stroke: '#A1A1AA' },
      infra: { fill: '#FFF4E8', stroke: '#E88A32' },
      compute: { fill: '#E8F3E9', stroke: '#31965C' },
      storage: { fill: '#EEF0F6', stroke: '#78839B' },
      api: { fill: '#EAF2FC', stroke: '#5285C4' },
      error: { fill: '#FCEBEC', stroke: '#CB6262' },
    },
    note: { fill: '#FFF9E6', stroke: '#D4B24C', text: '#3F3F46' },
    frame: { fill: '#F4F4F5', stroke: '#A1A1AA' },
    chart: { series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
      grid: '#ECECEF', axis: '#D4D4D8', muted: '#C4C4CC', good: '#0aac23', bad: '#dc3c3d', card: '#E4E4E7' },
  },
  dark: {
    bg: '#09090B', text: '#FAFAFA', sub: '#A1A1AA', edge: '#71717A', labelBg: '#09090B', labelText: '#A1A1AA', groupText: '#A1A1AA',
    roles: {
      external: { fill: '#18181B', stroke: '#71717A' },
      infra: { fill: '#2B1D0E', stroke: '#E88A32' },
      compute: { fill: '#0F2417', stroke: '#3DAA6B' },
      storage: { fill: '#1A1D26', stroke: '#8A94AB' },
      api: { fill: '#0E1B2D', stroke: '#6A9BD8' },
      error: { fill: '#2B1416', stroke: '#D97474' },
    },
    note: { fill: '#1E1B10', stroke: '#B8993F', text: '#D4D4D8' },
    frame: { fill: '#18181B', stroke: '#71717A' },
    chart: { series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
      grid: '#27272A', axis: '#3F3F46', muted: '#52525B', good: '#53c556', bad: '#eb6263', card: '#27272A' },
  },
};
const ROLE_NAMES: RoleName[] = ['external', 'infra', 'compute', 'storage', 'api', 'error'];
/** Role from style, else inferred from shape (cylinders are storage), else neutral. */
export const roleOf = (style: Record<string, string> | undefined, shape?: string): RoleName =>
  (style?.role as RoleName) && ROLE_NAMES.includes(style!.role as RoleName) ? (style!.role as RoleName) : shape === 'cylinder' ? 'storage' : 'external';

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

export function css(t: Theme): string {
  let r = '';
  for (const k of ROLE_NAMES) {
    const c = t.roles[k];
    r += `.kg.r-${k}{stroke:${c.stroke}}.kd.r-${k}{fill:${c.stroke}}`;
    r += `.r-${k}{fill:${c.fill};stroke:${c.stroke}}.g.r-${k}{fill:${c.fill}}.gt.r-${k}{fill:${k === 'external' ? t.groupText : c.stroke};stroke:none}.e.r-${k}{stroke:${c.stroke};fill:none}.a.r-${k}{fill:${c.stroke};stroke:none}`;
  }
  return `.n{stroke-width:1.25}.n.x{fill:none;stroke:none}` +
    `.t{fill:${t.text};font-size:${FS}px;font-weight:600}.s{fill:${t.sub};font-size:${SFS}px}` +
    `.cp{fill:${t.text};font-size:13px}.cp.mo{fill:${t.sub}}.ar{fill:${t.sub}}.mk{stroke-width:1}.mg,.kg{fill:none;stroke-width:1.5;stroke-linecap:round}.mkk{stroke-width:1}` +
    `.mk.added{fill:${t.roles.compute.fill};stroke:${t.roles.compute.stroke}}.mg.added{stroke:${t.roles.compute.stroke}}` +
    `.mk.removed{fill:${t.roles.error.fill};stroke:${t.roles.error.stroke}}.mg.removed{stroke:${t.roles.error.stroke}}` +
    `.mk.changed{fill:${t.roles.infra.fill};stroke:${t.roles.infra.stroke}}.md.changed{fill:${t.roles.infra.stroke}}` +
    `.e{fill:none;stroke:${t.edge};stroke-width:1.25}.e.d{stroke-dasharray:5 4}.e.h{stroke-width:2}.a{fill:${t.edge}}` +
    `.lb{fill:${t.labelBg}}.lt{fill:${t.labelText};font-size:${LFS}px}` +
    `.g{fill-opacity:.45;stroke-width:1;stroke-dasharray:5 4}.gt{font-size:12px;font-weight:600}.gd{font-weight:400;fill-opacity:.75}` +
    `.ti{fill:${t.text};font-size:16px;font-weight:400}.e.ll{stroke:${t.sub};stroke-width:1;stroke-dasharray:3 4;opacity:.6}.e.pn{stroke:${t.note.stroke};stroke-width:1}.nt{fill:${t.note.text};font-size:${NOTE.size}px;font-weight:400}.n.st{fill:${t.note.fill};stroke:none}.sta{fill:none;stroke-width:${NOTE.accent}}.sta.sn{stroke:${t.note.stroke}}.n.ac{stroke-width:1}.hl{stroke-width:2.5}.halo{fill:none;stroke-width:3;stroke-opacity:.28}.e.hl{stroke-width:2.5;stroke:${t.text}}.a.hl{fill:${t.text}}.g.hl{stroke-dasharray:none;stroke-width:1.75;fill-opacity:.75}.fr{fill:none;stroke:${t.frame.stroke};stroke-width:1}.ft{fill:${t.frame.fill};stroke:${t.frame.stroke};stroke-width:1}.fk{fill:${t.text};font-size:11px;font-weight:600}.fl{fill:${t.labelText};font-size:11px;stroke:${t.bg};stroke-width:4px;paint-order:stroke;stroke-linejoin:round}.fs{stroke:${t.frame.stroke};stroke-width:1;stroke-dasharray:5 4}.dim{opacity:.28}.dot{fill:${t.text}}.ring{fill:none;stroke:${t.text};stroke-width:1.5}` + r;
}

function textLines(lines: string[], cx: number, cy: number, cls: string, lh: number, fs: number, extra = ''): string {
  const n = lines.length;
  let s = '';
  for (let i = 0; i < n; i++) {
    const y = cy + (i - (n - 1) / 2) * lh + fs * BASE;
    s += `<text class="${cls}" x="${n1(cx)}" y="${n1(y)}" text-anchor="middle"${extra}>${esc(lines[i])}</text>`;
  }
  return s;
}

// Lightness encodes magnitude. Keep the strongest contrast against the page at the high end.
const ramp = [[31,29,53],[59,49,108],[95,76,173],[146,123,230],[195,174,255],[239,229,255]];
function heatPaint(value: number, theme: Theme) {
  const t = Math.min(1, Math.max(0, theme === THEMES.dark ? value : 1-value)) * (ramp.length-1);
  const i = Math.min(Math.floor(t), ramp.length-2);
  const rgb = ramp[i].map((v,k)=>Math.round(v+(ramp[i+1][k]-v)*(t-i)));
  // Choose whichever text color has the higher WCAG contrast ratio.
  const [r,g,b] = rgb.map(v=>((v/255+.055)/1.055)**2.4);
  return { fill:'rgb('+rgb.join(',')+')', ink:.2126*r+.7152*g+.0722*b > .179 ? '#000' : '#fff' };
}

/** Shape + text for one node, in node-local coordinates (origin = top-left). */
export function nodeInner(n: SceneNode, theme = THEMES.light): string {
  const { w, h } = n;
  const st = n.style;
  const heat = n.heat;
  const shade = heat === undefined ? '' : [237, 245, 255].map((v, i) =>
    Math.round(v + ([22, 76, 138][i] - v) * Math.max(0, Math.min(1, heat))).toString(16).padStart(2, '0')).join('');
  // colour always comes from the role class: Scribex colours by meaning (custom colours become roles when parsed)
  const attr = (shade ? ` style="fill:#${shade}"` : '') +
    (st?.dashed ? ' stroke-dasharray="5 4"' : '') + (st?.width ? ` stroke-width="${esc(st.width)}"` : '');
  const hl = st?.highlight ? ' hl' : '';
  const cls = n.shape === 'text' ? 'n x' : st?.pin && !st.role ? `n st${hl}` : `n r-${roleOf(st, n.shape)}${st?.activation ? ' ac' : ''}${hl}`;
  if (n.plot) return plotInner(n, theme);
  if (n.bar) return `<rect class="${cls}" width="${w}" height="${h}"/>` + textLines(n.lines, w / 2, -15, 't', LH, FS);
  // a legend key, drawn like a line of the change caption: a swatch in the key's colour, its mark, then the label
  if (st?.key) {
    const role = `r-${roleOf(st, n.shape)}`, cy = h / 2, top = cy - 7;
    const mark = st.key === 'added' ? `<path class="kg ${role}" d="M3.5 ${cy}h7M7 ${cy - 3.5}v7"/>`
      : st.key === 'removed' ? `<path class="kg ${role}" d="M3.5 ${cy}h7"/>`
      : st.key === 'changed' ? `<circle class="kd ${role}" cx="7" cy="${cy}" r="2.25"/>` : '';
    return `<rect class="n ${role} mkk${hl}" y="${top}" width="14" height="14" rx="4"/>${mark}<text class="cp" x="22" y="${n1(cy + 4.5)}">${esc(n.lines[0] ?? '')}</text>`;
  }
  // A pinned note is commentary: a pale card with an accent bar, smaller regular text, left-aligned
  if (n.shape === 'note' && st?.pin) {
    const role = st.role ? `r-${roleOf(st, n.shape)}` : 'sn';
    const top = (h - n.lines.length * NOTE.lineHeight) / 2 + NOTE.lineHeight / 2 + NOTE.size * BASE;
    return `<rect class="n st" width="${w}" height="${h}" rx="4"/><path class="sta ${role}" d="M${NOTE.accent / 2} 2V${n1(h - 2)}"/>` +
      n.lines.map((l, i) => `<text class="nt" x="${NOTE.padX + NOTE.accent}" y="${n1(top + i * NOTE.lineHeight)}">${esc(l)}</text>`).join('');
  }
  if (n.site) {
    const { polygon, title, width } = n.site;
    const fill = polygon ? `<polygon class="n r-${roleOf(st)}" points="${polygon.map(p => p.join(',')).join(' ')}"/>` : '';
    const label = n.lines.length ? `<rect class="lb" x="${4 - width / 2}" y="12" width="${width}" height="22" rx="4"/>` +
      textLines(n.lines, 4, 23, 't', LH, FS) : '';
    return `<title>${esc(title)}</title>${fill}<circle class="dot" cx="4" cy="4" r="4" stroke="white"/>${label}`;
  }
  if (n.cell) {
    const {fill, ink} = heatPaint(heat!,theme);
    return (n.cellTitle ? `<title>${esc(n.cellTitle)}</title>` : '') +
      `<rect width="${w}" height="${h}" fill="${fill}" shape-rendering="crispEdges"/>` +
      textLines(n.lines, w / 2, h / 2, 't', LH, FS, ` style="fill:${ink};font-variant-numeric:tabular-nums"`);
  }
  if (n.mark) {
    const m = n.mark;
    const paint = `class="${cls}"` + (m.branch && m.kind === 'pack' ? ' fill-opacity=".38"' : '');
    let svg = `<title>${esc(m.title)}</title>`;
    if (m.sector) {
      const [r, R, a, b] = m.sector, mid = (a + b) / 2;
      // n1 collapses the last-bit differences Math.sin/cos have across V8 builds (Node vs workerd)
      const point = (radius: number, t: number) => `${n1(w / 2 + radius * Math.cos(t))} ${n1(h / 2 + radius * Math.sin(t))}`;
      const arc = (radius: number, end: number, dir: number) =>
        [mid, end].map(t => `A${radius} ${radius} 0 0 ${dir} ${point(radius, t)}`).join('');
      svg += `<path ${paint} d="M${point(R, a)}${arc(R, b, 1)}L${point(r, b)}${arc(r, a, 0)}Z"/>`;
    } else if (m.kind === 'pack') {
      svg += `<circle ${paint} cx="${w / 2}" cy="${h / 2}" r="${w / 2}"/>`;
    } else svg += `<rect ${paint} width="${w}" height="${h}"/>`;
    if (m.label) {
      const [x, y] = m.label;
      let text = textLines(n.lines, x, y - (n.sub ? 9 : 0), 't', LH, FS);
      if (n.sub) text += textLines(n.sub, x, y + 10, 's', SLH, SFS);
      if (m.labelAngle) {
        const deg = Math.round(m.labelAngle * 180 / Math.PI * 100) / 100;
        text = `<g transform="rotate(${deg} ${n1(x)} ${n1(y)})">${text}</g>`;
      }
      svg += text;
    }
    return svg;
  }
  if (n.bubbleRadius !== undefined) {
    const circle = n.bubbleRadius > 0 ? `<circle class="${cls}" cx="${w / 2}" cy="46" r="${n1(n.bubbleRadius)}"/>` : '';
    return circle + textLines(n.lines, w / 2, 102, 't', LH, FS) + textLines(n.sub ?? [], w / 2, 121, 's', SLH, SFS);
  }
  if (st?.activation) return `<rect class="${cls}" x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="2"/>`;
  let shape: string;
  let cy = h / 2;
  switch (n.shape) {
    case 'round': shape = `<rect class="${cls}" x=".6" y=".6" width="${w - 1.2}" height="${h - 1.2}" rx="14"${attr}/>`; break;
    case 'pill': shape = `<rect class="${cls}" x=".6" y=".6" width="${w - 1.2}" height="${h - 1.2}" rx="${n1(h / 2)}"${attr}/>`; break;
    case 'circle': shape = `<ellipse class="${cls}" cx="${n1(w / 2)}" cy="${n1(h / 2)}" rx="${n1(w / 2 - 0.6)}" ry="${n1(h / 2 - 0.6)}"${attr}/>`; break;
    case 'diamond': shape = `<path class="${cls}" d="M${n1(w / 2)} .6L${n1(w - 0.6)} ${n1(h / 2)}L${n1(w / 2)} ${n1(h - 0.6)}L.6 ${n1(h / 2)}Z" stroke-linejoin="round"${attr}/>`; break;
    case 'hexagon': { const k = n1(Math.min(h * 0.3, w / 4)); shape = `<path class="${cls}" d="M${k} .6H${n1(w - +k)}L${n1(w - 0.6)} ${n1(h / 2)}L${n1(w - +k)} ${n1(h - 0.6)}H${k}L.6 ${n1(h / 2)}Z" stroke-linejoin="round"${attr}/>`; break; }
    case 'note': shape = `<path class="${cls}" d="M.6 .6H${w - 12}L${n1(w - 0.6)} 12V${n1(h - 0.6)}H.6Z M${w - 12} .6V12H${n1(w - 0.6)}" stroke-linejoin="round"${attr}/>`; break;
    case 'cylinder': {
      const ry = 7, rx = n1(w / 2 - 0.6);
      shape = `<path class="${cls}" d="M.6 ${ry}A${rx} ${ry - 0.6} 0 0 1 ${n1(w - 0.6)} ${ry}V${h - ry}A${rx} ${ry - 0.6} 0 0 1 .6 ${h - ry}Z M.6 ${ry}A${rx} ${ry - 0.6} 0 0 0 ${n1(w - 0.6)} ${ry}"${attr}/>`;
      cy += ry / 2;
      break;
    }
    case 'text': shape = ''; break;
    case 'initial': return `<circle cx="${n1(w / 2)}" cy="${n1(h / 2)}" r="${n1(w / 2 - 2)}" class="dot"/>`;
    case 'final': return `<circle cx="${n1(w / 2)}" cy="${n1(h / 2)}" r="${n1(w / 2 - 0.75)}" class="ring"/><circle cx="${n1(w / 2)}" cy="${n1(h / 2)}" r="${n1(w / 2 - 5)}" class="dot"/>`;
    default: shape = `<rect class="${cls}" x=".6" y=".6" width="${w - 1.2}" height="${h - 1.2}" rx="8"${attr}/>`;
  }
  if (hl && n.shape !== 'diamond' && n.shape !== 'circle' && n.shape !== 'text')
    shape = `<rect class="halo r-${roleOf(st, n.shape)}" x="-4.5" y="-4.5" width="${w + 9}" height="${h + 9}" rx="${n.shape === 'pill' ? n1(h / 2 + 4) : 11}" style="fill:none"/>` + shape;
  const ink = heat === undefined ? '' : ` style="fill:${heat > 0.57 ? '#fff' : '#101827'}"`;
  const sub = n.sub ?? [];
  const block = n.lines.length * LH + (sub.length ? SGAP + sub.length * SLH : 0);
  const top = cy - block / 2;
  let text = textLines(n.lines, w / 2, top + (n.lines.length * LH) / 2, st?.pin ? 't nt' : 't', LH, FS, ink);
  if (sub.length) text += textLines(sub, w / 2, top + n.lines.length * LH + SGAP + (sub.length * SLH) / 2, 's', SLH, SFS, ink);
  return shape + text;
}

/** Polyline with rounded corners; shortened at arrow ends so the line does not poke through the tip. */
export function edgePath(p: number[], trimStart: number, trimEnd: number, r = 6): string {
  const pts = p.slice();
  const trim = (i: number, j: number, d: number) => {
    const dx = pts[j] - pts[i], dy = pts[j + 1] - pts[i + 1], len = Math.hypot(dx, dy);
    if (len > d) { pts[i] += (dx / len) * d; pts[i + 1] += (dy / len) * d; }
  };
  const k = pts.length;
  if (trimEnd) trim(k - 2, k - 4, trimEnd);
  if (trimStart) trim(0, 2, trimStart);
  let d = `M${n1(pts[0])} ${n1(pts[1])}`;
  for (let i = 2; i < k - 2; i += 2) {
    const px = pts[i - 2], py = pts[i - 1], cx = pts[i], cy = pts[i + 1], nx = pts[i + 2], ny = pts[i + 3];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5) { d += `L${n1(cx)} ${n1(cy)}`; continue; }
    const ax = cx - ((cx - px) / l1) * rr, ay = cy - ((cy - py) / l1) * rr;
    const bx = cx + ((nx - cx) / l2) * rr, by = cy + ((ny - cy) / l2) * rr;
    d += `L${n1(ax)} ${n1(ay)}Q${n1(cx)} ${n1(cy)} ${n1(bx)} ${n1(by)}`;
  }
  d += `L${n1(pts[k - 2])} ${n1(pts[k - 1])}`;
  return d;
}

function arrowHead(tx: number, ty: number, fx: number, fy: number, cls = 'a'): string {
  const dx = tx - fx, dy = ty - fy, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, L = 8, W = 3.5;
  const bx = tx - ux * L, by = ty - uy * L;
  return `<path class="${cls}" d="M${n1(tx)} ${n1(ty)}L${n1(bx - uy * W)} ${n1(by + ux * W)}L${n1(bx + uy * W)} ${n1(by - ux * W)}Z"/>`;
}

export function edgeInner(e: SceneEdge): string {
  const p = e.points;
  if (p.length < 4) return '';
  const end = e.arrow !== 'none', start = e.arrow === 'both';
  const role = e.style?.role;
  const rc = role ? ` r-${roleOf(e.style)}` : '';
  if (e.band !== undefined) {
    const [x, y, X, Y] = p, mid = (x + X) / 2, r = e.band / 2;
    return `<path class="r-${roleOf(e.style)}" style="stroke:none;fill-opacity:.88" d="M${x} ${y-r}C${mid} ${y-r} ${mid} ${Y-r} ${X} ${Y-r}V${Y+r}C${mid} ${Y+r} ${mid} ${y+r} ${x} ${y+r}Z"><title>${esc(e.description ?? '')}</title></path>`;
  }
  if (e.style?.pinline) return `<path class="e pn" d="${edgePath(p, 0, 0, 4)}"/>`;
  if (e.style?.lifeline) return `<path class="e ll" d="M${n1(p[0])} ${n1(p[1])}V${n1(p[p.length - 1])}"/>`;
  const hl = e.style?.highlight ? ' hl' : '';
  const cls = 'e' + rc + (e.line === 'dashed' || role === 'error' ? ' d' : e.line === 'thick' ? ' h' : '') + hl;
  let s = `<path class="${cls}" d="${edgePath(p, start ? 6 : 0, end ? 6 : 0)}"/>`;
  const k = p.length;
  if (end) s += arrowHead(p[k - 2], p[k - 1], p[k - 4], p[k - 3], 'a' + rc + hl);
  if (start) s += arrowHead(p[0], p[1], p[2], p[3], 'a' + rc + hl);
  return s;
}

export function labelInner(e: SceneEdge): string {
  const l = e.label;
  if (!l) return '';
  return `<rect class="lb" x="${n1(l.x)}" y="${n1(l.y)}" width="${l.w}" height="${l.h}" rx="4"/>` +
    textLines(l.lines, l.x + l.w / 2, l.y + l.h / 2, 'lt', LLH, LFS);
}

/** Sequence frame: a thin box with a tab naming the kind (loop, alt, ...) and the condition; else/and sections
 *  are a dashed divider with their condition. */
function frameInner(g: SceneGroup): string {
  const kind = g.style!.frame!;
  const cond = g.label ? `[${g.label}]` : '';
  if (kind === 'else' || kind === 'and') {
    return `<path class="fs" d="M${n1(g.x)} ${n1(g.y + 4)}H${n1(g.x + g.w)}"/>` +
      (cond ? `<rect class="lb" x="${n1(g.x + 8)}" y="${n1(g.y + 8)}" width="${Math.round(cond.length * 4.8 + 10)}" height="14" rx="3"/>` +
        `<text class="fl" x="${n1(g.x + 12)}" y="${n1(g.y + 18)}">${esc(cond)}</text>` : '');
  }
  const tw = Math.round(kind.length * 6.6 + 18);
  return `<rect class="fr" x="${n1(g.x)}" y="${n1(g.y)}" width="${n1(g.w)}" height="${n1(g.h)}" rx="4"/>` +
    `<path class="ft" d="M${n1(g.x)} ${n1(g.y + 4)}Q${n1(g.x)} ${n1(g.y)} ${n1(g.x + 4)} ${n1(g.y)}H${n1(g.x + tw)}V${n1(g.y + 13)}L${n1(g.x + tw - 7)} ${n1(g.y + 20)}H${n1(g.x)}Z"/>` +
    `<text class="fk" x="${n1(g.x + 8)}" y="${n1(g.y + 14)}">${esc(kind)}</text>` +
    (cond ? `<text class="fl" x="${n1(g.x + tw + 8)}" y="${n1(g.y + 14)}">${esc(cond)}</text>` : '');
}

export function groupInner(g: SceneGroup): string {
  if (g.style?.frame) return frameInner(g);
  // a legend is a caption: its title in line with the first row of keys, no box
  if (g.style?.legend) return `<text class="gt" x="${n1(g.x)}" y="${n1(g.y + 14)}">${esc(g.label)}</text>`;
  const role = roleOf(g.style);
  const hl = g.style?.highlight ? ' hl' : '';
  const tip = g.tip ? `<title>${esc(g.tip)}</title>` : '';
  return `<rect class="g r-${role}${hl}" x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="12"/>` +
    `<text class="gt r-${role}" x="${n1(g.x + 14)}" y="${n1(g.y + 19)}">${tip}${esc(g.label)}${g.desc ? `<tspan class="gd" dx="8">${esc(g.desc)}</tspan>` : ''}</text>`;
}

export const TITLE_H = 44;


// The caption above the diagram: a decision cue, or what changed since the compared version. 13px regular in the
// body ink, so it reads as a note rather than competing with node titles; each change has a small role-coloured
// marker (+ added, − removed, ● changed) in place of a verb.
const CAP = { line: 19, gap: 5, mark: 22 };
const capLines = (s: Scene) => s.changes ? s.changes.reduce((n, c) => n + c.lines.length, 0) : s.guide?.length ?? 0;

/** Styles for the goal line and contract panel, added only to diagrams that draw them. */
export const codeCss = (t: Theme) =>
  `.gl{font-weight:600}.ct-t{fill:${t.text};font-size:14px;font-weight:600}.ct-s{fill:${t.sub};font-size:12px}.ct-x{fill-opacity:.55}.ct-k{fill:${t.sub};font-size:12px;font-weight:600}.ct-r{fill:none;stroke:${t.frame.stroke};stroke-opacity:.6}.ct-hl{fill:${t.roles.api.fill};opacity:0}`;

/** The contract panel of a code diagram. With `steps`, each row carries the data-step of its message. */
export function contractTable(scene: Scene, stepOf?: Map<string, number>): string {
  const c = scene.contracts;
  if (!c) return '';
  const { width, indent } = c;
  const t = (text: string, cls: string, x: number, y: number) => `<text class="${cls}" x="${x}" y="${n1(y)}">${esc(text)}</text>`;
  const rule = (y: number) => `<path class="ct-r" d="M0 ${n1(y)}H${width}"/>`;
  let y = 44, body = '';
  if (c.files.length) {
    y += 12;
    for (const f of c.files) { y += 21; const k = f.change === 'existing' ? 'ct-s ct-x' : 'ct-s'; body += t(f.change[0].toUpperCase() + f.change.slice(1), k, 16, y - 5) + t(f.path, k, indent, y - 5); }
    y += 6;
  }
  for (const r of c.rows) {
    const top = y, step = stepOf?.get(r.edge);
    let row = rule(y);
    y += 24;
    row += t(r.ref, 'ct-t', 16, y);
    for (const l of r.signature) { row += t(l, 'ct-t', indent, y); y += 20; }
    for (const l of r.code) { row += t(l, 'ct-s', indent, y); y += 17; }
    for (const l of r.types) { row += t(l, 'ct-s', indent, y); y += 17; }
    if (r.tests.length) {
      y += 6;
      row += t('Tests', 'ct-k', 16, y);
      for (const l of r.tests) { row += t(l, 'ct-s', indent, y); y += 17; }
    }
    y += 6;
    const hl = `<rect class="ct-hl" x="1" y="${n1(top + 1)}" width="${width - 2}" height="${n1(y - top - 1)}"/>`;
    body += `<g data-contract="${esc(r.ref)}"${step ? ` data-step="${step}"` : ''}>${hl}${row}</g>`;
  }
  const unchanged = scene.nodes.some(n => n.style?.unchanged);
  body += rule(y) + t('Key', 'ct-t', 16, y + 26) + t('Solid = call · Dashed = reply' + (unchanged ? ' · Grey dashed box = unchanged' : ''), 'ct-s', indent, y + 25) + t('Match message IDs to methods and tests.', 'ct-s', indent, y + 43);
  y += 60;
  return `<g transform="translate(${c.x} ${c.y})"><rect class="ct-r" width="${width}" height="${y}" rx="8"/>` +
    t(c.files.length ? 'Files, methods and tests' : 'Methods and tests', 'ti', 16, 28) + body + '</g>';
}

/** Message ID → its 1-based step, counted the way sequenceSteps numbers the drawn messages. */
export function stepsOf(scene: Scene): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of scene.edges) if (!e.style?.lifeline && !e.style?.pinline) out.set(e.id, out.size + 1);
  return out;
}

export function headingHeight(s: Scene) {
  const lines = capLines(s) + (s.goal?.length ?? 0);
  if (!lines) return s.title ? TITLE_H : 0;
  return (s.title ? TITLE_H : 14) + lines * CAP.line + Math.max(0, (s.changes?.length ?? 1) - 1) * CAP.gap + 8;
}

// arrows in the muted ink, so the names on either side carry the line
const arrows = (t: string) => esc(t).replace(/[→↔]/g, '<tspan class="ar">$&</tspan>');

function marker(kind: string, y: number) {
  // a 14px rounded square centred on the line's x-height
  const x = 32, top = y - 11;
  const box = `<rect class="mk ${kind}" x="${x}" y="${top}" width="14" height="14" rx="4"/>`;
  const cx = x + 7, cy = top + 7;
  if (kind === 'added') return box + `<path class="mg ${kind}" d="M${cx - 3.5} ${cy}h7M${cx} ${cy - 3.5}v7"/>`;
  if (kind === 'removed') return box + `<path class="mg ${kind}" d="M${cx - 3.5} ${cy}h7"/>`;
  if (kind === 'changed') return box + `<circle class="md ${kind}" cx="${cx}" cy="${cy}" r="2.25"/>`;
  return '';
}

export function heading(s: Scene) {
  let text = s.title ? `<text class="ti" x="32" y="34">${esc(s.title)}</text>` : '';
  let y = (s.title ? TITLE_H : 14) + 14;
  for (const line of s.goal ?? []) { text += `<text class="cp gl" x="32" y="${y}">${esc(line)}</text>`; y += CAP.line; }
  if (s.changes) {
    for (const c of s.changes) {
      text += marker(c.kind, y);
      for (const line of c.lines) {
        text += `<text class="cp${c.kind === 'more' ? ' mo' : ''}" x="${c.kind === 'more' ? 32 : 32 + CAP.mark}" y="${y}">${arrows(line)}</text>`;
        y += CAP.line;
      }
      y += CAP.gap;
    }
  } else s.guide?.forEach(line => { text += `<text class="cp" x="32" y="${y}">${arrows(line)}</text>`; y += CAP.line; });
  return text;
}

/** `focus:` keeps the named nodes/groups (and what connects them) at full strength and dims the rest. */
export function focusSets(scene: Scene): { nodes: Set<string>; edges: Set<string>; groups: Set<string> } | undefined {
  if (!scene.focus?.length) return undefined;
  const want = new Set(scene.focus);
  const nodes = new Set<string>(), groups = new Set<string>(), edges = new Set<string>();
  const inside = (n: SceneNode, g: SceneGroup) => n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h;
  for (const n of scene.nodes) if (want.has(n.id) || (n.style?.pin ?? '').split(',').some(t => want.has(t.trim()))) nodes.add(n.id);
  for (const g of scene.groups) if (want.has(g.id)) { groups.add(g.id); for (const n of scene.nodes) if (inside(n, g)) nodes.add(n.id); }
  for (const g of scene.groups) if (!groups.has(g.id) && scene.nodes.some(n => nodes.has(n.id) && inside(n, g))) groups.add(g.id);
  for (const e of scene.edges) if ((nodes.has(e.from) && nodes.has(e.to)) || e.style?.highlight || want.has(e.id)) edges.add(e.id);
  // sequence: lifelines and activation bars of focused participants stay too
  for (const n of scene.nodes) if (n.id.startsWith('act:') && nodes.has(n.id.split(':')[1])) nodes.add(n.id);
  return { nodes, edges, groups };
}

/** Group equal-density cells into horizontal runs to keep the DOM small. */
export function fieldInner(scene: Scene, theme = THEMES.light) {
  if (scene.heatScale) {
    const {min,max} = scene.heatScale;
    const x = scene.width/2-64, y = scene.height-32;
    const swatches = Array.from({length:8},(_,i) =>
      `<rect x="${x+16*i}" y="${y-5}" width="16" height="10" fill="${heatPaint(i/7,theme).fill}"/>`).join('');
    return `<g shape-rendering="crispEdges">${swatches}</g>` +
      `<text class="s" text-anchor="end" x="${x-10}" y="${y+4}">${esc(String(min))}</text>` +
      `<text class="s" x="${x+138}" y="${y+4}">${esc(String(max))}</text>`;
  }
  const grid = scene.field;
  if (!grid) return '';
  const paths = Array<string>(32).fill('');
  for (let i = 0; i < grid.length;) {
    const start = i, v = grid[i++];
    while (i < grid.length && i % 120 && grid[i] === v) i++;
    paths[v] += `M${32 + start % 120 * 6} ${32 + Math.floor(start / 120) * 6}h${6 * (i - start)}v6H${32 + start % 120 * 6}Z`;
  }
  return paths.map((d, i) => d ? `<path shape-rendering="crispEdges" fill="rgb(${[237, 245, 255].map((v, j) =>
    Math.round(v + ([22, 76, 138][j] - v) * i / 31)).join(',')})" d="${d}"/>` : '').join('');
}

/**
 * A class for the SVGs drawn with one palette. An SVG inlined in HTML shares its <style> with the whole page, so
 * two diagrams in different themes would restyle each other; scoped CSS only reaches the SVGs carrying this class.
 */
export function themeClass(t: Theme): string {
  let h = 2166136261;
  const json = JSON.stringify(t);
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 16777619);
  return 'sx-' + (h >>> 0).toString(36);
}

/** Prefix every selector with :where(.cls), which adds no specificity, so a page's own overrides still apply. */
export function scopeCss(text: string, cls: string): string {
  return text.replace(/([^{}]+)\{/g, (_, sel: string) => sel.split(',').map(x => `:where(.${cls}) ${x.trim()}`).join(',') + '{');
}

export interface SvgOptions {
  theme?: string | Theme;
  background?: boolean;
  /** For SVG inlined in HTML: scope the CSS to this SVG's palette, so diagrams in other themes on the page keep theirs. */
  scoped?: boolean;
  /** Tag each message and its label with the same 1-based replay position. */
  sequenceSteps?: boolean;
  /**
   * Draw edges in when the SVG appears in a browser, one after another. `true` draws the highlighted edges in order
   * (every edge when none is highlighted); a list of edge ids draws only those, e.g. the edges a replay step adds.
   * Dashed edges fade in instead. Off for readers who prefer reduced motion; still images are unaffected.
   */
  animate?: boolean | readonly string[];
}

/** Edge draw-in and fade, outside the palette scoping (it holds keyframes) and colour-free, so safe to share. */
export const ANIMATE_CSS =
  '.sx-anim .sx-dr .e:not(.d){stroke-dasharray:1;animation:sx-draw .7s cubic-bezier(.65,0,.35,1) both;animation-delay:calc(var(--d)*110ms + 120ms)}' +
  '.sx-anim .sx-dr .e.d{animation:sx-fade .5s both;animation-delay:calc(var(--d)*110ms + 120ms)}' +
  '.sx-anim .sx-dr .a{animation:sx-fade .25s both;animation-delay:calc(var(--d)*110ms + 650ms)}' +
  '.sx-anim .sx-drl{animation:sx-fade .3s both;animation-delay:calc(var(--d)*110ms + 500ms)}' +
  '@keyframes sx-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}@keyframes sx-fade{from{opacity:0}}' +
  '@media(prefers-reduced-motion:reduce){.sx-anim *{animation:none!important}}';
/** A still SVG also eases its focus in: what is out of focus dims after the page shows it. */
const DIM_CSS = '.sx-anim .dim{animation:sx-dim .5s both}@keyframes sx-dim{from{opacity:1}}';

/** Wrap a drawn edge (edgeInner) so it draws itself in as the `d`th of its set; dashed edges fade instead. */
export const drawInEdge = (inner: string, d: number) => inner &&
  `<g class="sx-dr" style="--d:${d}">${inner.replace(/^<path class="(e(?![^"]* d\b)[^"]*)"/, '<path pathLength="1" class="$1"')}</g>`;
/** Wrap an edge's label (labelInner) so it fades in as its edge finishes. */
export const drawInLabel = (inner: string, d: number) => inner && `<g class="sx-drl" style="--d:${d}">${inner}</g>`;
/** Stagger positions for n edges: about 110 ms apart, never more than ~1.5 s for the whole set. */
export const staggerOf = (n: number) => { const step = Math.min(1, 14 / Math.max(1, n - 1)); return (i: number) => Math.round(i * step * 100) / 100; };

/** The edges to draw in, in drawing order. */
function drawOrder(scene: Scene, animate: SvgOptions['animate']): Map<string, number> {
  const plain = scene.edges.filter(e => e.points.length >= 4 && e.band === undefined && !e.style?.lifeline && !e.style?.pinline);
  const picked = Array.isArray(animate) ? plain.filter(e => animate.includes(e.id))
    : animate ? (plain.some(e => e.style?.highlight) ? plain.filter(e => e.style?.highlight)
      // every edge: sweep from where the flow starts, by each edge's start point
      : [...plain].sort((a, b) => a.points[0] + a.points[1] - (b.points[0] + b.points[1]))) : [];
  const at = staggerOf(picked.length);
  return new Map(picked.map((e, i) => [e.id, at(i)]));
}

function svgIds(scene: Scene, theme: Theme, scopedClass: string): string {
  let h = 2166136261;
  const mix = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
  mix(scene.title ?? '');
  mix('\0'); mix(String(scene.width)); mix('\0'); mix(String(scene.height));
  // theme and the scoped class, so a light and a dark copy of one scene do not share an id
  mix('\0'); mix(scopedClass); mix('\0'); mix(JSON.stringify({ ...theme, chart: undefined })); // chart colours came later: ids stay as they were
  for (const n of scene.nodes) { mix('\0'); mix(n.id); }
  return (h >>> 0).toString(36);
}

export function renderSvg(scene: Scene, opts: SvgOptions = {}): string {
  const theme = typeof opts.theme === 'object' ? opts.theme : THEMES[opts.theme ?? scene.theme ?? 'light'] ?? THEMES.light;
  const top = headingHeight(scene);
  const W = scene.width, H = scene.height + top;
  const cls = opts.scoped ? themeClass(theme) : '';
  const order = drawOrder(scene, opts.animate);
  const anim = order.size > 0 || (opts.animate === true && !!focusSets(scene));
  const id = svgIds(scene, theme, cls);
  const title = scene.title || 'Diagram';
  const names = scene.nodes.filter(n => n.lines.length && !n.style?.activation).slice(0, 12).map(n => n.lines[0]);
  const desc = names.join(', ');
  const styles = css(theme) + (scene.contracts || scene.goal ? codeCss(theme) : '') + (scene.nodes.some(n => n.plot) ? chartCss(theme) : '');
  let s = `<svg xmlns="http://www.w3.org/2000/svg"${cls || anim ? ` class="${[cls, anim ? 'sx-anim' : ''].filter(Boolean).join(' ')}"` : ''} width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FAMILY)}" role="img" aria-labelledby="scribex-title-${id} scribex-desc-${id}"><title id="scribex-title-${id}">${esc(title)}</title><desc id="scribex-desc-${id}">${esc(desc)}</desc><style>${cls ? scopeCss(styles, cls) : styles}${anim ? ANIMATE_CSS + DIM_CSS : ''}</style>`;
  if (opts.background !== false) s += `<rect width="${W}" height="${H}" fill="${theme.bg}"/>`;
  s += heading(scene);
  s += top ? `<g transform="translate(0 ${top})">` : '<g>';
  s += fieldInner(scene,theme);
  if (scene.contracts) s += contractTable(scene, opts.sequenceSteps ? stepsOf(scene) : undefined);
  const f = focusSets(scene);
  const dim = (on: boolean, inner: string) => (f && !on && inner ? `<g class="dim">${inner}</g>` : inner);
  // sequence frames are drawn last so activation bars never cover their tabs
  for (const g of scene.groups) if (!g.style?.frame) s += dim(!f || f.groups.has(g.id), groupInner(g));
  for (const draw of [edgeInner, labelInner]) {
    let step = 0;
    for (const e of scene.edges) {
      let inner = draw(e);
      const d = order.get(e.id);
      if (d !== undefined) inner = draw === edgeInner ? drawInEdge(inner, d) : drawInLabel(inner, d);
      if (opts.sequenceSteps && !e.style?.lifeline && !e.style?.pinline) {
        step++;
        if (inner) inner = `<g data-step="${step}">${inner}</g>`;
      }
      s += dim(!f || f.edges.has(e.id), inner);
    }
  }
  for (const n of scene.nodes) {
    const id = opts.sequenceSteps ? ` data-part="${esc(n.id)}"` : '';
    s += dim(!f || f.nodes.has(n.id), `<g${id} transform="translate(${n.x} ${n.y})">${nodeInner(n,theme)}</g>`);
  }
  for (const g of scene.groups) if (g.style?.frame) s += dim(!f, groupInner(g));
  return s + '</g></svg>';
}

/** `type: chart` styles: added only to a chart's SVG. Text keeps the text inks; a series colour marks identity only. */
export function chartCss(t: Theme): string {
  const c = t.chart ?? THEMES.light.chart!;
  return c.series.map((v, i) => `.c${i}{stroke:${v}}.f${i}{fill:${v}}`).join('') +
    `.pg{stroke:${c.grid};stroke-width:1;shape-rendering:crispEdges}.pa{stroke:${c.axis};stroke-width:1;shape-rendering:crispEdges}` +
    `.pt{fill:${t.sub};font-size:12px;font-variant-numeric:tabular-nums}.pv{fill:${t.text};font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}` +
    `.pn{fill:${t.text};font-size:13px;font-weight:600}.pn.dm{fill:${t.sub};font-weight:400}.ps{fill:${t.sub};font-weight:400}.pe{font-size:12.5px}` +
    `.pl{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.pw{fill:none;stroke-width:1.5;stroke-dasharray:4 4;opacity:.5}` +
    `.pk{stroke:${t.bg};stroke-width:2}.pm{fill:${c.muted}}.ph{fill:transparent}.pld{stroke:${c.axis};stroke-dasharray:2 3}` +
    `.pr{stroke:${t.sub};stroke-width:1.25;stroke-dasharray:5 4}.pr.cr{stroke:${c.bad}}.pwx{stroke:${t.text};stroke-width:2;stroke-dasharray:3 2}` +
    `.pq{stroke:${t.note.stroke};stroke-width:1;stroke-dasharray:3 3}.pqc{fill:${t.note.fill};stroke:${t.note.stroke}}.pqt{fill:${t.note.text};font-size:12px}` +
    `.sc{fill:${t.bg};stroke:${c.card}}.sl{fill:${t.sub};font-size:13px}.sv{fill:${t.text};font-size:40px;font-weight:600;letter-spacing:-.03em;font-variant-numeric:tabular-nums}` +
    `.su{fill:${t.sub};font-size:20px;font-weight:500;letter-spacing:0}.sd{fill:${t.text};font-size:13px}.sx{fill:${t.sub};font-size:12px}` +
    `.ig{fill:${c.good}}.ib{fill:${c.bad}}.in{fill:${t.sub}}.mt{fill:${c.grid}}`;
}

/** One chart mark, in its node's coordinates. */
function plotInner(n: SceneNode, theme: Theme): string {
  const p = n.plot!;
  const tx = (x: number, y: number, cls: string, body: string, anchor = '') => `<text class="${cls}" x="${n1(x)}" y="${n1(y)}"${anchor ? ` text-anchor="${anchor}"` : ''}>${body}</text>`;
  switch (p.kind) {
    case 'grid': {
      let s = '';
      for (const t of p.ticks) s += p.across
        ? `<path class="pg" d="M${n1(t.at)} 0V${n1(p.h)}"/>` + tx(t.at, p.h + 20, 'pt', esc(t.label), 'middle')
        : `<path class="pg" d="M0 ${n1(t.at)}H${n1(p.w)}"/>` + tx(-10, t.at + 4, 'pt', esc(t.label), 'end');
      s += p.across ? `<path class="pa" d="M${n1(p.zero)} 0V${n1(p.h)}"/>` : `<path class="pa" d="M0 ${n1(p.zero)}H${n1(p.w)}"/>`;
      for (const c of p.cats) s += tx(c.at, p.h + 22, 'pt', esc(c.label), 'middle');
      return s;
    }
    case 'line': case 'step': {
      const c = p.color;
      let s = p.was ? `<path class="pw c${c}" d="${p.was}"/>` : '';
      s += `<path class="pl c${c}" d="${p.d}"/>`;
      for (const q of p.points) if (q.dot && q !== p.points[p.points.length - 1]) s += `<circle class="f${c} pk" cx="${n1(q.x)}" cy="${n1(q.y)}" r="3.5"/>`;
      const e = p.end, lx = n.w + 14;
      if (e.x < n.w - 1) s += `<path class="pld" d="M${n1(e.x + 7)} ${n1(e.y)}H${n1(lx - 4)}"/>`;
      s += `<circle class="f${c} pk" cx="${n1(e.x)}" cy="${n1(e.y)}" r="4.5"/>`;
      s += tx(lx, e.ly + 4.5, 'pv pe', `${esc(e.value)}<tspan class="ps" dx="4">${esc(e.name)}</tspan>`);
      for (const q of p.points) s += `<circle class="ph" cx="${n1(q.x)}" cy="${n1(q.y)}" r="9"><title>${esc(q.tip)}</title></circle>`;
      return s;
    }
    case 'bar': {
      const x0 = p.labelW + p.zero, x1 = x0 + p.len, y = 0, h = p.bh, r = Math.min(4, Math.abs(p.len));
      const d = p.len >= 0
        ? `M${n1(x0)} ${y}H${n1(x1 - r)}Q${n1(x1)} ${y} ${n1(x1)} ${y + r}V${h - r}Q${n1(x1)} ${h} ${n1(x1 - r)} ${h}H${n1(x0)}Z`
        : `M${n1(x0)} ${y}H${n1(x1 + r)}Q${n1(x1)} ${y} ${n1(x1)} ${y + r}V${h - r}Q${n1(x1)} ${h} ${n1(x1 + r)} ${h}H${n1(x0)}Z`;
      let s = `<title>${esc(p.label + ' · ' + p.value + (p.was ? ' · ' + p.was.text : ''))}</title>`;
      s += tx(p.nameX, h / 2 + 4.5, p.dim ? 'pn dm' : 'pn', esc(p.label), 'end');
      if (p.len) s += `<path class="${p.dim ? 'pm' : 'f' + p.color}" d="${d}"/>`;
      if (p.was && Number.isFinite(p.was.at)) s += `<path class="pwx" d="M${n1(p.labelW + p.was.at)} -5V${h + 5}"/>`;
      s += tx(p.labelW + p.valueX, h / 2 + 4.5, 'pv', esc(p.value) + (p.was ? `<tspan class="ps" dx="8">${esc(p.was.text)}</tspan>` : ''), p.len < 0 ? 'end' : '');
      return s;
    }
    case 'rule':
      return p.vertical
        ? `<path class="pr${p.critical ? ' cr' : ''}" d="M${n1(p.y)} -6V${n1(p.w)}"/>` + tx(p.y + 6, -8, 'pt', esc(p.text))
        : `<path class="pr${p.critical ? ' cr' : ''}" d="M0 ${n1(p.y)}H${n1(n.w)}"/>` + tx(n.w - 4, p.y - 7, 'pt', esc(p.text), 'end');
    case 'note':
      return `<path class="pq" d="M${n1(p.x)} -8V${n1(p.h)}"/><rect class="pqc" x="${n1(p.x + p.cardX)}" y="-32" width="${p.cardW}" height="24" rx="4"/>` +
        tx(p.x + p.cardX + 9, -15.5, 'pqt', esc(p.text));
    case 'stat': {
      const pad = 18, R = p.rows;
      let s = `<rect class="sc" x=".5" y=".5" width="${n.w - 1}" height="${n.h - 1}" rx="12"/>` + tx(pad, R.label, 'sl', esc(p.label));
      const unit = p.unit ? `<tspan class="su" dx="${p.unit === '%' ? 2 : 6}">${esc(p.unit)}</tspan>` : '';
      s += tx(pad, R.value, 'sv', esc(p.value) + unit);
      if (p.delta) {
        const { dir, good } = p.delta, cls = good === undefined ? 'in' : good ? 'ig' : 'ib', cy = R.delta - 4.5;
        const icon = dir === 'up' ? `M${pad} ${cy + 4}l5 -8l5 8Z` : dir === 'down' ? `M${pad} ${cy - 4}l5 8l5 -8Z` : `M${pad} ${cy - 1}h10v2h-10Z`;
        s += `<path class="${cls}" d="${icon}"/>` + tx(pad + 16, R.delta, 'sd', esc(p.delta.text));
      }
      if (p.spark) s += `<g transform="translate(${pad} ${R.extra})"><path class="pl c0" d="${p.spark.d}"/><circle class="f0 pk" cx="${n1(p.spark.end[0])}" cy="${n1(p.spark.end[1])}" r="3"/></g>`;
      if (p.meter) {
        const W = n.w - 2 * pad;
        s += `<rect class="mt" x="${pad}" y="${R.extra}" width="${W}" height="8" rx="4"/>`;
        if (p.meter.fill > 0) s += `<rect class="f0" x="${pad}" y="${R.extra}" width="${n1(Math.max(8, W * p.meter.fill))}" height="8" rx="4"/>`;
        s += tx(pad, R.extra + 26, 'sx', esc(p.meter.text));
      }
      p.desc.forEach((l, i) => { s += tx(pad, R.desc + i * 16, 'sx', esc(l)); });
      return s;
    }
  }
}
