// Live agent benchmark: Claude creates and edits diagrams in dgm, Mermaid and Excalidraw JSON.
// It measures output tokens, latency, cost, validity and correctness, the last graded against the expected
// graph (titles, descriptions, roles, edges, edge labels, group membership, and deletions).
//
//   pnpm tsx packages/bench/src/agent.ts --selftest        # grade the reference answers (no API calls)
//   pnpm tsx packages/bench/src/agent.ts                   # print the plan and a cost estimate, call nothing
//   pnpm tsx packages/bench/src/agent.ts --yes             # run it (needs ANTHROPIC_API_KEY or `ant auth login`)
//
// Flags: --model claude-opus-5-5   --effort low|medium|high   --formats dgm,mermaid,mermaid-sr,excalidraw
//        --show (print the prompts)   --tasks gen,edit   --cases checkout,signup   --n 1 (repeats)   --concurrency 4   --limit N
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { apply, clone, diffText, parse, patchText, print, ROLES, type Doc } from '@scribex/core';
import { layout, type Scene } from '@scribex/layout';
import { toExcalidraw } from '@scribex/excalidraw';
import { THEMES } from '@scribex/render-svg';
import { getEncoding } from 'js-tiktoken';
import { DSL_PRIMER, PATCH_PRIMER } from '../../cloudflare/src/tools.ts';
import { corpus } from './corpus.ts';
import { edits, toMermaid, type Edit } from './formats.ts';

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const MODEL = opt('model', 'claude-opus-5-5');
const EFFORT = opt('effort', 'medium') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const FORMATS = opt('formats', 'dgm,mermaid,mermaid-sr,excalidraw').split(',') as Format[];
const TASKS = opt('tasks', 'gen,edit').split(',');
const CASES = opt('cases', '').split(',').filter(Boolean);
const N = Number(opt('n', '1'));
const CONC = Number(opt('concurrency', '4'));
const LIMIT = Number(opt('limit', '0'));

// $ per million tokens: input, output (cache reads 0.1x input, cache writes 1.25x input)
const PRICE: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5], 'claude-fable-5-2': [8, 40],
};

// ---------- normalised graph used for grading ----------
type Format = 'dgm' | 'mermaid' | 'mermaid-sr' | 'excalidraw';
interface GNode { full: string; role?: string; groups: string[] }
interface G { nodes: GNode[]; edges: { from: number; to: number; label: string }[]; groups: { title: string; role?: string }[] }
const norm = (s: string) => s.toLowerCase().replace(/<br\s*\/?>/g, ' ').replace(/&[a-z]+;|#quot;/g, '').replace(/[^a-z0-9]+/g, '');
const split = (label: string) => { const [t, ...d] = label.split(' | '); return { title: t, desc: d.join(' | ') }; };
const FILL2ROLE = new Map<string, string>();
for (const t of Object.values(THEMES)) for (const [r, c] of Object.entries(t.roles)) FILL2ROLE.set(c.fill.toLowerCase(), r);
const roleOfFill = (fill?: string) => (fill ? FILL2ROLE.get(fill.toLowerCase()) : undefined);

function fromDoc(doc: Doc): G {
  const groupChain = (gid?: string) => { const out: string[] = []; while (gid) { const g = doc.groups.get(gid); if (!g) break; out.push(norm(g.label)); gid = g.parent; } return out; };
  const idx = new Map<string, number>();
  const nodes = [...doc.nodes.values()].map((n, i) => {
    idx.set(n.id, i);
    return { full: norm(n.label), role: n.style?.role ?? (n.shape === 'cylinder' ? 'storage' : undefined), groups: groupChain(n.group) };
  });
  const edges = [...doc.edges.values()].filter(e => idx.has(e.from) && idx.has(e.to)).map(e => ({ from: idx.get(e.from)!, to: idx.get(e.to)!, label: norm(e.label ?? '') }));
  return { nodes, edges, groups: [...doc.groups.values()].map(g => ({ title: norm(g.label), role: g.style?.role })) };
}

// Mermaid has no Node-friendly DOMPurify; its sanitiser is irrelevant for parsing, so stub it.
let mermaidP: Promise<typeof import('mermaid').default> | undefined;
async function mermaid() {
  mermaidP ??= (async () => {
    const req = createRequire(import.meta.resolve('mermaid'));
    const dp = (await import(req.resolve('dompurify').replace(/purify\.cjs\.js$/, 'purify.es.mjs'))).default;
    Object.assign(dp, { addHook() {}, removeHook() {}, removeHooks() {}, sanitize: (s: string) => s });
    const m = (await import('mermaid')).default;
    await m.parse('flowchart TD\n a-->b');
    return m;
  })();
  return mermaidP;
}
async function fromMermaid(text: string): Promise<G> {
  const m = await mermaid();
  await m.parse(text);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = (await m.mermaidAPI.getDiagramFromText(text)).db as any;
  const classes: Map<string, { styles: string[] }> = db.getClasses();
  const fillOf = (styles: string[] = []) => styles.map(s => /fill:\s*(#[0-9a-f]{3,8})/i.exec(s)?.[1]).find(Boolean);
  const roleFrom = (cls: string[] = [], styles: string[] = []) => {
    for (const c of cls) { if ((ROLES as readonly string[]).includes(c)) return c; const r = roleOfFill(fillOf(classes.get(c)?.styles)); if (r) return r; }
    return roleOfFill(fillOf(styles));
  };
  const subs: { id: string; title: string; nodes: string[]; classes?: string[] }[] = db.getSubGraphs();
  const parentOf = new Map<string, string>();
  for (const s of subs) for (const n of s.nodes) parentOf.set(n, s.id);
  const subById = new Map(subs.map(s => [s.id, s]));
  const chain = (id: string) => { const out: string[] = []; let p = parentOf.get(id); while (p) { out.push(norm(subById.get(p)?.title ?? p)); p = parentOf.get(p); } return out; };
  const styleRe = (id: string) => new RegExp(`^\\s*style\\s+${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(.+)$`, 'm').exec(text)?.[1].split(',');
  const idx = new Map<string, number>();
  const nodes: GNode[] = [];
  for (const v of db.getVertices().values() as Iterable<{ id: string; text?: string; classes?: string[]; styles?: string[] }>) {
    if (subById.has(v.id)) continue;
    idx.set(v.id, nodes.length);
    nodes.push({ full: norm((v.text ?? v.id).replace(/\*\*/g, '')), role: roleFrom(v.classes, v.styles ?? styleRe(v.id)), groups: chain(v.id) });
  }
  const edges = (db.getEdges() as { start: string; end: string; text?: string }[]).filter(e => idx.has(e.start) && idx.has(e.end))
    .map(e => ({ from: idx.get(e.start)!, to: idx.get(e.end)!, label: norm(e.text ?? '') }));
  return { nodes, edges, groups: subs.map(s => ({ title: norm(s.title), role: roleFrom(s.classes, styleRe(s.id)) })) };
}

type El = { id: string; type: string; x: number; y: number; width: number; height: number; text?: string; containerId?: string | null; groupIds?: string[]; isDeleted?: boolean; backgroundColor?: string; strokeColor?: string; points?: [number, number][]; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null };
function fromExcalidraw(elements: El[]): G {
  const els = elements.filter(e => !e.isDeleted);
  const byId = new Map(els.map(e => [e.id, e]));
  const arrows = els.filter(e => e.type === 'arrow');
  const arrowGroups = new Set(arrows.flatMap(a => a.groupIds ?? []));
  const texts = els.filter(e => e.type === 'text');
  const shapes = els.filter(e => ['rectangle', 'ellipse', 'diamond'].includes(e.type) && !(e.groupIds ?? []).some(g => arrowGroups.has(g)) && e.strokeColor !== 'transparent');
  const inside = (a: El, b: El, pad = 0) => a.x >= b.x - pad && a.y >= b.y - pad && a.x + a.width <= b.x + b.width + pad && a.y + a.height <= b.y + b.height + pad;
  const containers = new Set(shapes.filter(s => shapes.some(o => o !== s && inside(o, s))));
  const owned = new Set<string>();
  const textOf = (s: El) => {
    const bound = texts.filter(t => t.containerId === s.id);
    const grouped = s.groupIds?.length ? texts.filter(t => !t.containerId && t.groupIds?.some(g => s.groupIds!.includes(g))) : [];
    const ts = [...bound, ...grouped].sort((a, b) => a.y - b.y);
    for (const t of ts) owned.add(t.id);
    return ts.map(t => t.text ?? '').join(' ');
  };
  const nodeEls = shapes.filter(s => !containers.has(s));
  const nodes: GNode[] = nodeEls.map(s => ({ full: norm(textOf(s)), role: roleOfFill(s.backgroundColor), groups: [] }));
  for (const a of arrows) for (const t of texts) if (t.containerId === a.id || (a.groupIds?.length && t.groupIds?.some(g => a.groupIds!.includes(g)))) owned.add(t.id);
  // container labels: own text, else the topmost free text inside its top band
  const groups = [...containers].map(c => {
    let label = textOf(c);
    if (!label) {
      const free = texts.filter(t => !owned.has(t.id) && inside(t, c, 2) && t.y < c.y + 48).sort((a, b) => a.y - b.y)[0];
      if (free) { owned.add(free.id); label = free.text ?? ''; }
    }
    return { el: c, title: norm(label), role: roleOfFill(c.backgroundColor) };
  });
  nodeEls.forEach((s, i) => { nodes[i].groups = groups.filter(g => inside(s, g.el)).sort((a, b) => a.el.width * a.el.height - b.el.width * b.el.height).map(g => g.title); });
  const nodeAt = (x: number, y: number) => {
    let best = -1, area = Infinity;
    nodeEls.forEach((s, i) => { if (x >= s.x - 24 && x <= s.x + s.width + 24 && y >= s.y - 24 && y <= s.y + s.height + 24 && s.width * s.height < area) { best = i; area = s.width * s.height; } });
    return best;
  };
  const resolve = (b: { elementId: string } | null | undefined, x: number, y: number) => {
    if (b) { let el = byId.get(b.elementId); if (el?.type === 'text' && el.containerId) el = byId.get(el.containerId); const i = el ? nodeEls.indexOf(el) : -1; if (i >= 0) return i; }
    return nodeAt(x, y);
  };
  const edges: G['edges'] = [];
  for (const a of arrows) {
    const p = a.points?.length ? a.points : [[0, 0], [a.width, a.height]] as [number, number][];
    const from = resolve(a.startBinding, a.x + p[0][0], a.y + p[0][1]), to = resolve(a.endBinding, a.x + p[p.length - 1][0], a.y + p[p.length - 1][1]);
    const label = texts.filter(t => t.containerId === a.id || (a.groupIds?.length && t.groupIds?.some(g => a.groupIds!.includes(g)))).map(t => t.text).join(' ');
    if (from >= 0 && to >= 0) edges.push({ from, to, label: norm(label) });
  }
  return { nodes, edges, groups: groups.map(({ title, role }) => ({ title, role })) };
}

// ---------- facts ----------
interface Fact { what: string; ok: (g: G) => boolean }
function findNode(g: G, title: string, desc: string) {
  const t = norm(title), td = t + norm(desc);
  const exact = g.nodes.findIndex(n => n.full === td);
  if (exact >= 0) return exact;
  const titled = g.nodes.findIndex(n => n.full === t);
  return titled >= 0 ? titled : g.nodes.findIndex(n => n.full.startsWith(t));
}
function facts(expected: Doc, base?: Doc): Fact[] {
  const out: Fact[] = [];
  const at = (id: string) => split(expected.nodes.get(id)!.label);
  const marker = (id: string) => ['initial', 'final'].includes(expected.nodes.get(id)?.shape ?? '');
  for (const n of expected.nodes.values()) {
    if (marker(n.id)) continue; // unlabelled start/end dots: nothing to grade by name
    const { title, desc } = split(n.label);
    out.push({ what: `node "${title}"`, ok: g => findNode(g, title, desc) >= 0 });
    if (desc) out.push({ what: `"${title}" description`, ok: g => { const i = findNode(g, title, desc); return i >= 0 && g.nodes[i].full.includes(norm(desc)); } });
    const role = n.style?.role ?? (n.shape === 'cylinder' ? 'storage' : undefined);
    if (role) out.push({ what: `"${title}" role ${role}`, ok: g => { const i = findNode(g, title, desc); return i >= 0 && (g.nodes[i].role ?? 'external') === role; } });
    for (let gid = n.group; gid; gid = expected.groups.get(gid)?.parent) {
      const gl = norm(expected.groups.get(gid)!.label);
      out.push({ what: `"${title}" in group "${expected.groups.get(gid)!.label}"`, ok: g => { const i = findNode(g, title, desc); return i >= 0 && g.nodes[i].groups.includes(gl); } });
    }
  }
  for (const gr of expected.groups.values()) {
    out.push({ what: `group "${gr.label}"`, ok: g => g.groups.some(x => x.title === norm(gr.label)) });
    if (gr.style?.role) out.push({ what: `group "${gr.label}" role`, ok: g => g.groups.some(x => x.title === norm(gr.label) && x.role === gr.style!.role) });
  }
  const hasEdge = (g: G, a: { title: string; desc: string }, b: { title: string; desc: string }, undirected: boolean) => {
    const i = findNode(g, a.title, a.desc), j = findNode(g, b.title, b.desc);
    return g.edges.filter(e => (e.from === i && e.to === j) || (undirected && e.from === j && e.to === i));
  };
  for (const e of expected.edges.values()) {
    if (marker(e.from) || marker(e.to)) continue;
    const a = at(e.from), b = at(e.to), und = e.arrow !== 'end';
    out.push({ what: `edge ${a.title} -> ${b.title}`, ok: g => hasEdge(g, a, b, und).length > 0 });
    if (e.label) out.push({ what: `edge ${a.title} -> ${b.title} label`, ok: g => hasEdge(g, a, b, und).some(x => x.label === norm(e.label!)) });
  }
  if (base) {
    const titles = new Set([...expected.nodes.values()].map(n => norm(split(n.label).title)));
    for (const n of base.nodes.values()) {
      const { title, desc } = split(n.label);
      if (!titles.has(norm(title))) out.push({ what: `"${title}" removed`, ok: g => findNode(g, title, desc) < 0 || g.nodes[findNode(g, title, desc)].full.length > norm(title + desc).length + 8 });
    }
    for (const e of base.edges.values()) {
      if (expected.edges.has(e.id) || !expected.nodes.has(e.from) || !expected.nodes.has(e.to)) continue;
      const a = at(e.from), b = at(e.to);
      if ([...expected.edges.values()].some(x => x.from === e.from && x.to === e.to)) continue;
      out.push({ what: `edge ${a.title} -> ${b.title} removed`, ok: g => hasEdge(g, a, b, false).length === 0 });
    }
  }
  return out;
}

// ---------- prompts ----------
const ROLE_TABLE = ROLES.map(r => `  ${r.padEnd(8)} fill ${THEMES.light.roles[r].fill}  stroke ${THEMES.light.roles[r].stroke}`).join('\n');
const COMMON = `You write architecture diagrams. Follow this design system: every component has a Title and an optional short description; colour by semantic role, never decoration; group boundaries are dashed containers; arrows are orthogonal connectors.
Roles and colours:
${ROLE_TABLE}
Answer with exactly one fenced code block and nothing else.`;
const SYSTEM: Record<Format, { gen: string; edit: string }> = {
  dgm: {
    gen: `${COMMON}\nWrite dgm source.\n\n${DSL_PRIMER}`,
    edit: `${COMMON}\nYou are given dgm source. Reply with a dgm patch only (not the whole diagram).\n\n${DSL_PRIMER}\n\n${PATCH_PRIMER}`,
  },
  mermaid: {
    gen: `${COMMON}\nWrite a Mermaid flowchart. Put the description on a second line with <br/>. Colour roles with classDef (name the class after the role) and class statements; groups are subgraphs styled with \`style <id> fill:...,stroke:...,stroke-dasharray:5 4\`.`,
    edit: `${COMMON}\nYou are given a Mermaid flowchart. Reply with the complete updated Mermaid source. Keep the same conventions (descriptions after <br/>, classDef per role, styled subgraphs).`,
  },
  'mermaid-sr': {
    gen: '',
    edit: `${COMMON}\nYou are given a Mermaid flowchart. Reply with search/replace edits only, in this format (one or more blocks; each SEARCH must match the current file exactly, once):\n<<<<<<< SEARCH\nexact existing lines\n=======\nreplacement lines\n>>>>>>> REPLACE\nTo insert, search for an anchor line and repeat it in the replacement. Keep the conventions (descriptions after <br/>, classDef per role, styled subgraphs). Mind linkStyle indexes if you add or remove edges.`,
  },
  excalidraw: {
    gen: `${COMMON}\nWrite an Excalidraw file as JSON: {"type":"excalidraw","version":2,"elements":[...]}. Nodes are rectangle/ellipse/diamond elements with backgroundColor = role fill, strokeColor = role stroke, fillStyle "solid", roughness 0, and a bound text element (containerId) holding "Title\\nDescription". Arrows have points and startBinding/endBinding {"elementId", "focus":0, "gap":4}; their labels are bound text elements. Groups are dashed rectangles (strokeStyle "dashed") that geometrically contain their nodes, with a free text label inside the top-left. Lay it out cleanly: no overlaps, consistent spacing.`,
    edit: `${COMMON}\nYou are given an Excalidraw file. Reply with JSON {"upsert":[complete elements to add or replace, by id],"delete":[ids to remove]}. Keep the existing conventions (role colours, bound text "Title\\nDescription", bound arrows, dashed group rectangles that contain their nodes). Move or resize anything the change requires so nothing overlaps.`,
  },
};

function spec(doc: Doc): string {
  const t = (id: string) => `"${split(doc.nodes.get(id)!.label).title}"`;
  const lines = [`Create a diagram${doc.meta.title ? ` titled "${doc.meta.title}"` : ''}, reading ${doc.meta.direction ?? 'down'}.`, '', 'Components:'];
  for (const n of doc.nodes.values()) {
    const { title, desc } = split(n.label);
    const role = n.style?.role ?? (n.shape === 'cylinder' ? 'storage' : undefined);
    lines.push(`- "${title}"${desc ? `, description "${desc}"` : ''}${role ? `, role ${role}` : ''}${n.shape !== 'box' && n.shape !== 'cylinder' ? `, shape ${n.shape}` : ''}`);
  }
  if (doc.groups.size) {
    lines.push('', 'Groups (dashed boundaries):');
    for (const g of doc.groups.values()) {
      const members = [...doc.nodes.values()].filter(n => n.group === g.id).map(n => t(n.id));
      const kids = [...doc.groups.values()].filter(k => k.parent === g.id).map(k => `group "${k.label}"`);
      lines.push(`- "${g.label}"${g.style?.role ? ` (role ${g.style.role})` : ''} contains ${[...members, ...kids].join(', ')}`);
    }
  }
  lines.push('', 'Connections:');
  for (const e of doc.edges.values()) {
    const kind = e.arrow === 'both' ? ' (two-way)' : e.arrow === 'none' ? ' (no arrowhead)' : '';
    lines.push(`- ${t(e.from)} → ${t(e.to)}${e.label ? `, labelled "${e.label}"` : ''}${e.line !== 'solid' ? `, ${e.line}` : ''}${kind}`);
  }
  return lines.join('\n');
}
function instruction(base: Doc, ed: Edit): string {
  const t = (id: string) => `"${split((base.nodes.get(id) ?? { label: id }).label).title}"`;
  const out: string[] = [];
  const added = new Map<string, string>();
  for (const op of ed.ops) {
    if (op.op === 'put_node' && !base.nodes.has(op.id)) {
      const { title, desc } = split(op.label ?? op.id);
      added.set(op.id, `"${title}"`);
      out.push(`Add a component "${title}"${desc ? ` with description "${desc}"` : ''}${op.style?.role ? ` and the ${op.style.role} role` : ''}.`);
    } else if (op.op === 'put_node') {
      if (op.label) { const { title, desc } = split(op.label); out.push(`Rename ${t(op.id)} to "${title}"${desc ? ` and set its description to "${desc}"` : ''}.`); }
      if (op.style?.role) out.push(`Give ${t(op.id)} the ${op.style.role} role.`);
    } else if (op.op === 'put_edge') {
      out.push(`Add an arrow from ${added.get(op.from) ?? t(op.from)} to ${added.get(op.to) ?? t(op.to)}${op.label ? ` labelled "${op.label}"` : ''}.`);
    } else if (op.op === 'del_node') out.push(`Delete ${t(op.id)} and its connections.`);
    else if (op.op === 'del_edge') { const e = base.edges.get(op.id)!; out.push(`Remove the arrow from ${t(e.from)} to ${t(e.to)}.`); }
  }
  return out.join(' ');
}

// ---------- answers ----------
const lastBlock = (s: string) => { const m = [...s.matchAll(/```[\w-]*\n([\s\S]*?)```/g)]; return m.length ? m[m.length - 1][1] : s.trim(); };
function searchReplace(src: string, answer: string): string {
  const blocks = [...answer.matchAll(/<<<<<<< SEARCH\n([\s\S]*?)\n?=======\n([\s\S]*?)\n?>>>>>>> REPLACE/g)];
  if (!blocks.length) throw new Error('no search/replace blocks');
  for (const [, s, r] of blocks) {
    const i = src.indexOf(s);
    if (i < 0 || src.indexOf(s, i + 1) >= 0) throw new Error(`SEARCH ${i < 0 ? 'not found' : 'not unique'}: ${s.slice(0, 60)}`);
    src = src.slice(0, i) + r + src.slice(i + s.length);
  }
  return src;
}
interface Graded { valid: boolean; error?: string; score: number; exact: boolean; failed: string[] }
async function grade(format: Format, task: 'gen' | 'edit', answer: string, ctx: { base?: Doc; baseMermaid?: string; baseExcalidraw?: El[] }, expect: Fact[]): Promise<Graded> {
  let g: G;
  try {
    const body = lastBlock(answer);
    if (format === 'dgm') {
      if (task === 'gen') {
        const { doc, diagnostics } = parse(body);
        const errs = diagnostics.filter(d => d.severity === 'error');
        if (errs.length) throw new Error(errs.map(d => `line ${d.line}: ${d.message}`).join('; '));
        g = fromDoc(doc);
      } else {
        const r = patchText(ctx.base!, body, { force: true });
        if (!r.ok) throw new Error(r.problems.join('; '));
        g = fromDoc(r.doc);
      }
    } else if (format === 'mermaid') g = await fromMermaid(body);
    else if (format === 'mermaid-sr') g = await fromMermaid(searchReplace(ctx.baseMermaid!, answer.includes('<<<<<<< SEARCH') ? answer.replace(/```[\w-]*\n?/g, '') : body));
    else {
      const j = JSON.parse(body);
      if (task === 'gen') { if (!Array.isArray(j.elements)) throw new Error('no elements array'); g = fromExcalidraw(j.elements); }
      else {
        const m = new Map(ctx.baseExcalidraw!.map(e => [e.id, e]));
        for (const id of j.delete ?? []) m.delete(id);
        for (const e of j.upsert ?? []) m.set(e.id, { ...(m.get(e.id) ?? {}), ...e });
        g = fromExcalidraw([...m.values()]);
      }
    }
  } catch (e) {
    return { valid: false, error: String((e as Error).message ?? e).slice(0, 300), score: 0, exact: false, failed: [] };
  }
  const failed = expect.filter(f => !f.ok(g)).map(f => f.what);
  return { valid: true, score: 1 - failed.length / expect.length, exact: failed.length === 0, failed };
}

// ---------- jobs ----------
interface Job { id: string; format: Format; task: 'gen' | 'edit'; case: string; edit?: string; system: string; user: string; reference: string; ctx: Parameters<typeof grade>[3]; expect: Fact[] }
function jobs(): Job[] {
  const out: Job[] = [];
  for (const c of corpus().filter(c => c.kind === 'real' && c.doc.meta.type !== 'sequence' && (!CASES.length || CASES.includes(c.name)))) {
    const doc = c.doc, mm = toMermaid(doc), scene: Scene = layout(doc), ex = toExcalidraw(scene);
    const exJson = JSON.stringify(ex);
    for (const format of FORMATS) {
      if (TASKS.includes('gen') && SYSTEM[format].gen) {
        const reference = format === 'dgm' ? print(doc) : format === 'mermaid' ? mm : exJson;
        out.push({ id: `${c.name}/gen/${format}`, format, task: 'gen', case: c.name, system: SYSTEM[format].gen, user: spec(doc), reference: '```\n' + reference + '\n```', ctx: {}, expect: facts(doc) });
      }
      if (!TASKS.includes('edit')) continue;
      for (const ed of edits(doc)) {
        const after = clone(doc);
        apply(after, ed.ops);
        const src = format === 'dgm' ? print(doc) : format === 'excalidraw' ? exJson : mm;
        let reference: string;
        if (format === 'dgm') reference = '```\n' + diffText(doc, after) + '\n```';
        else if (format === 'mermaid') reference = '```\n' + toMermaid(after) + '\n```';
        else if (format === 'mermaid-sr') reference = `<<<<<<< SEARCH\n${mm.trimEnd()}\n=======\n${toMermaid(after).trimEnd()}\n>>>>>>> REPLACE`;
        else {
          const next = toExcalidraw(layout(after, { prev: scene })).elements as El[];
          const before = new Map((ex.elements as El[]).map(e => [e.id, JSON.stringify(e)]));
          reference = '```json\n' + JSON.stringify({ upsert: next.filter(e => before.get(e.id) !== JSON.stringify(e)), delete: [...before.keys()].filter(id => !next.some(e => e.id === id)) }) + '\n```';
        }
        out.push({
          id: `${c.name}/edit:${ed.name}/${format}`, format, task: 'edit', case: c.name, edit: ed.name, system: SYSTEM[format].edit,
          user: `Current diagram:\n\`\`\`\n${src}\`\`\`\n\nChange: ${instruction(doc, ed)}`, reference,
          ctx: { base: doc, baseMermaid: mm, baseExcalidraw: ex.elements as El[] }, expect: facts(after, doc),
        });
      }
    }
  }
  return LIMIT ? out.slice(0, LIMIT) : out;
}

// ---------- run ----------
interface Result extends Graded { id: string; format: Format; task: string; case: string; edit?: string; rep: number; inputTokens: number; outputTokens: number; answerTokens: number; ms: number; cost: number; stop?: string }
const enc = getEncoding('o200k_base');
const est = (s: string) => enc.encode(s).length;

async function main() {
  const all = jobs();
  if (flag('show')) { for (const j of all) console.log(`=== ${j.id}\n--- system\n${j.system}\n--- user\n${j.user}\n`); return; }
  if (flag('selftest')) {
    let bad = 0;
    for (const j of all) {
      const r = await grade(j.format, j.task, j.reference, j.ctx, j.expect);
      if (!r.exact) { bad++; console.log('FAIL', j.id, r.error ?? '', r.failed.slice(0, 5)); }
    }
    // negative control: answering an edit with "no change" must not grade exact
    let caught = 0, controls = 0;
    for (const j of all.filter(j => j.task === 'edit')) {
      const noop = j.format === 'dgm' ? '```\n# nothing\n```' : j.format === 'mermaid' ? '```\n' + j.ctx.baseMermaid + '```'
        : j.format === 'mermaid-sr' ? '<<<<<<< SEARCH\nflowchart\n=======\nflowchart\n>>>>>>> REPLACE' : '```json\n{"upsert":[],"delete":[]}\n```';
      const r = await grade(j.format, j.task, noop, j.ctx, j.expect);
      controls++;
      if (!r.exact) caught++; else { bad++; console.log('NOT CAUGHT', j.id); }
    }
    console.log(`selftest: ${all.length - (bad - (controls - caught))}/${all.length} reference answers exact; ${caught}/${controls} no-op edits caught (${all.reduce((s, j) => s + j.expect.length, 0)} facts)`);
    process.exit(bad ? 1 : 0);
  }
  const [pin, pout] = PRICE[MODEL] ?? [4, 20];
  const estIn = all.reduce((s, j) => s + est(j.system + j.user), 0) * N;
  const estOut = all.reduce((s, j) => s + est(j.reference) * 1.3 + 400, 0) * N; // + thinking allowance
  console.log(`${all.length * N} requests on ${MODEL} (effort ${EFFORT}): ~${(estIn / 1e3).toFixed(0)}k input, ~${(estOut / 1e3).toFixed(0)}k output tokens, roughly $${((estIn * pin + estOut * pout) / 1e6).toFixed(2)}`);
  if (!flag('yes')) { console.log('Dry run. Add --yes to call the API.'); return; }

  const client = new Anthropic({ maxRetries: 4 });
  const results: Result[] = [];
  const queue = all.flatMap(j => Array.from({ length: N }, (_, rep) => ({ j, rep })));
  let done = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { j, rep } = item;
      const t0 = performance.now();
      try {
        const msg = await client.beta.messages.stream({
          model: MODEL, max_tokens: 64000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          output_config: { effort: EFFORT },
          system: [{ type: 'text', text: j.system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: j.user }],
        }).finalMessage();
        const ms = performance.now() - t0;
        const answer = msg.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('');
        const g = msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens'
          ? { valid: false, error: `stop_reason ${msg.stop_reason}`, score: 0, exact: false, failed: [] }
          : await grade(j.format, j.task, answer, j.ctx, j.expect);
        const u = msg.usage;
        const inTok = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        const answerTokens = answer ? (await client.messages.countTokens({ model: MODEL, messages: [{ role: 'user', content: answer }] })).input_tokens - 7 : 0;
        const cost = (u.input_tokens * pin + (u.cache_read_input_tokens ?? 0) * pin * 0.1 + (u.cache_creation_input_tokens ?? 0) * pin * 1.25 + u.output_tokens * pout) / 1e6;
        results.push({ ...g, id: j.id, format: j.format, task: j.task, case: j.case, edit: j.edit, rep, inputTokens: inTok, outputTokens: u.output_tokens, answerTokens, ms, cost, stop: msg.stop_reason ?? undefined });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) { console.error('No credentials: run `ant auth login` or set ANTHROPIC_API_KEY.'); process.exit(1); }
        const msg = e instanceof Anthropic.APIError ? `API ${e.status}: ${e.message}` : String(e);
        results.push({ id: j.id, format: j.format, task: j.task, case: j.case, edit: j.edit, rep, valid: false, error: msg, score: 0, exact: false, failed: [], inputTokens: 0, outputTokens: 0, answerTokens: 0, ms: performance.now() - t0, cost: 0 });
      }
      process.stdout.write(`\r${++done}/${all.length * N}`);
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  console.log();
  report(results);
}

function report(results: Result[]) {
  const outDir = fileURLToPath(new URL('../out/', import.meta.url));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}agent-${MODEL}-${EFFORT}.json`, JSON.stringify(results, null, 1));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const rows: string[] = [];
  const label: Record<Format, Record<string, string>> = {
    dgm: { gen: 'dgm source', edit: 'dgm patch' }, mermaid: { gen: 'Mermaid', edit: 'Mermaid rewrite' },
    'mermaid-sr': { gen: '', edit: 'Mermaid search/replace' }, excalidraw: { gen: 'Excalidraw JSON', edit: 'Excalidraw upsert/delete' },
  };
  for (const task of ['gen', 'edit']) for (const f of FORMATS) {
    const rs = results.filter(r => r.task === task && r.format === f);
    if (!rs.length) continue;
    rows.push(`| ${task === 'gen' ? 'create' : 'edit'} | ${label[f][task]} | ${rs.length} | ${(100 * mean(rs.map(r => +r.valid))).toFixed(0)}% | ${(100 * mean(rs.map(r => r.score))).toFixed(1)} | ${(100 * mean(rs.map(r => +r.exact))).toFixed(0)}% | ${mean(rs.map(r => r.answerTokens)).toFixed(0)} | ${mean(rs.map(r => r.outputTokens)).toFixed(0)} | ${mean(rs.map(r => r.inputTokens)).toFixed(0)} | ${(mean(rs.map(r => r.ms)) / 1000).toFixed(1)} s | $${rs.reduce((s, r) => s + r.cost, 0).toFixed(3)} |`);
  }
  const fails = results.filter(r => !r.exact).map(r => `- \`${r.id}\`${r.rep ? ` #${r.rep}` : ''}: ${r.valid ? r.failed.slice(0, 4).join('; ') : `invalid: ${r.error}`}`);
  const md = `# Live agent benchmark: ${MODEL}, effort ${EFFORT}

Claude creates each example diagram from a prose spec and makes five edits to it, in each format. Answers are parsed by
the real parser (dgm, Mermaid's own parser, JSON for Excalidraw) and graded against the expected graph: titles,
descriptions, roles, edges, edge labels, group membership and removals. Regenerate with
\`pnpm tsx packages/bench/src/agent.ts --yes\` (\`--selftest\` checks the grader against reference answers without calling the API).

| task | format | runs | valid | score | exact | answer tokens | output tokens (incl. thinking) | input tokens | latency | cost |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
${rows.join('\n')}

## Misses

${fails.join('\n') || 'None.'}
`;
  writeFileSync(fileURLToPath(new URL(`../../../docs/agent-bench${MODEL === 'claude-opus-5-5' && EFFORT === 'medium' ? '' : `-${MODEL}-${EFFORT}`}.md`, import.meta.url)), md);
  console.log(md);
}

await main();
