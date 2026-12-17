import {
  type Arrow, type Diagnostic, type Doc, type Line, type Op, type Shape,
  DIRECTION_ALIASES, META_KEYS, PLAN_KEYS, ROLE_ALIASES, SHAPE_ALIASES, emptyDoc,
} from './types.ts';
import { apply } from './apply.ts';
import { closest, slug } from './util.ts';
import { nearestRole } from './colour.ts';
import { groupIssues } from './groups.ts';
import { lineOf } from './loc.ts';

export type Mode = 'doc' | 'patch';
export interface ParseResult {
  ops: Op[];
  diagnostics: Diagnostic[];
  /** `@base <hash>` header in patches. */
  base?: string;
}

const ID_RE = /^[A-Za-z0-9_][\w.-]*$/;
const ARROW_RE = /<?(?:={2,}|-\.+-|-{2,}|\.{2,}|-)>?/y;
const RAW_EDGE_ID = /^([\w.-]+)->([\w.-]+)(#\d+)?$/;
const FLAGS = new Set(['dashed', 'dotted', 'thick', 'solid', 'bold', 'highlight', 'soft']);
const STYLE_KEYS = new Set(['ref', 'signature', 'types', 'tests', 'file', 'change', 'method', 'vars', 'step', 'value', 'column', 'x', 'y', 'width', 'opacity', 'parent', 'group', 'role', 'pin', 'side', 'after', 'before', 'in', 'frame', 'constraint']);
const KNOWN_TYPES = new Set(['flowchart', 'flow', 'state', 'sequence', 'heatgraph', 'heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi']);
const KNOWN_THEMES = new Set(['light', 'dark']);
const FRAME_KINDS = new Set(['loop', 'alt', 'opt', 'par', 'critical', 'break']);
const NOTE_SIDES: Record<string, string | undefined> = { on: undefined, over: 'over', 'left of': 'left', 'right of': 'right', above: 'top', below: 'bottom' };
const NOTE_RE = /^note\s+(?:([A-Za-z0-9_][\w.-]*)\s+)?(on|over|left of|right of|above|below)\s+([^:]+):(.*)$/i;
const IGNORED_MERMAID = /^(linkStyle|click|accTitle|accDescr)\b/;

/** colour attributes: Scribex colours by meaning, so these become the nearest role (see colour.ts) */
const COLOUR_KEYS = new Set(['fill', 'stroke', 'color', 'colour', 'background']);
const ROLES_HINT = 'colour comes from the role: external, infra, compute, storage, api or error';

/**
 * Resolve requested colours ([fill=…], Mermaid fill:…) against a style: the first one that is a colour becomes the
 * role, unless the style already names a role. Warns either way, so nobody expects their exact colour.
 */
function colourToRole(asked: [string, string][], style: Record<string, string | null>, warn: (m: string, h?: string) => void) {
  const colours: [string, string][] = [];
  for (const [k, v] of asked) {
    if (nearestRole(v)) colours.push([k, v]);
    else warn(`'${k}=${v}' ignored: not a colour`, ROLES_HINT);
  }
  if (!colours.length) return;
  const list = colours.map(([k, v]) => `${k}=${v}`).join(', ');
  if (style.role) return warn(`'${list}' ignored: the role (${style.role}) sets the colour`, ROLES_HINT);
  const role = nearestRole(colours[0][1])!;
  style.role = role;
  warn(`'${list}' read as role ${role}: Scribex colours by meaning, not by value`, `write [${role}] instead; ${ROLES_HINT}`);
}

/** Mermaid CSS (`fill:#f00,stroke:#333,stroke-width:2px`) as node style: colours become a role (colourToRole) */
function mermaidStyle(css: string, warn: (m: string, h?: string) => void): Record<string, string> {
  const style: Record<string, string | null> = {}, asked: [string, string][] = [];
  for (const decl of css.split(/[,;]/)) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const k = decl.slice(0, i).trim().toLowerCase(), v = decl.slice(i + 1).trim();
    if (COLOUR_KEYS.has(k)) asked.push([k, v]);
    else if (k === 'stroke-dasharray' && v && v !== 'none' && v !== '0') style.dashed = 'true';
  }
  // fill says the most about meaning; stroke and text colour are fallbacks
  asked.sort((a, b) => ['fill', 'background', 'stroke', 'color', 'colour'].indexOf(a[0]) - ['fill', 'background', 'stroke', 'color', 'colour'].indexOf(b[0]));
  colourToRole(asked, style, warn);
  return style as Record<string, string>;
}

interface ArrowTok { line: Line; arrow: Arrow; reverse: boolean; label?: string }
interface Endpoint { id: string; label?: string; shape?: Shape; explicit: boolean }

function parseArrow(tok: string): ArrowTok | null {
  const left = tok.startsWith('<'), right = tok.endsWith('>');
  const body = tok.slice(left ? 1 : 0, right ? -1 : undefined);
  if (!left && !right && body.length < 2) return null; // a lone '-' inside an id
  if (body === '-' && !left && !right) return null;
  const line: Line = body.includes('.') ? 'dashed' : body.startsWith('=') ? 'thick' : 'solid';
  if (left && right) return { line, arrow: 'both', reverse: false };
  if (left) return { line, arrow: 'end', reverse: true };
  if (right) return { line, arrow: 'end', reverse: false };
  return { line, arrow: 'none', reverse: false };
}

export function unquote(s: string): string {
  s = s.trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  return s.replace(/\\n/g, '\n');
}

function escaped(text: string, i: number) {
  let n = 0;
  while (text[--i] === '\\') n++;
  return n % 2 === 1;
}

/**
 * Comments, outside quotes:
 * - `#` followed by whitespace or end of line (`# note`, `label  # note`). `#42`, `#hot` and `C#` are text.
 * - `//` or `%%` at the start of the line or after whitespace.
 */
function stripComment(line: string): string {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && !escaped(line, i)) q = !q;
    else if (!q) {
      // `#` starts a comment only when followed by whitespace (or end of line): `issue #42` and `#hot` stay,
      // `label  # note` and a line `# note` are comments. `//` and `%%` are comments after whitespace too.
      if (c === '#' && (i === 0 || /\s/.test(line[i - 1])) && (line[i + 1] === undefined || /\s/.test(line[i + 1])))
        return line.slice(0, i);
      // `//` and `%%` start a comment only at the beginning of the line or after whitespace, so `100%%` stays text.
      if (((c === '%' && line[i + 1] === '%') || (c === '/' && line[i + 1] === '/')) && (i === 0 || /\s/.test(line[i - 1])))
        return line.slice(0, i);
    }
  }
  return line;
}

/** True when `index` is outside double quotes, so a `#` there can be a comment. */
function outsideQuotes(line: string, index: number): boolean {
  let q = false;
  for (let i = 0; i < index; i++) if (line[i] === '"' && !escaped(line, i)) q = !q;
  return !q;
}

/**
 * `#word` with no space is text inside a label (`issue #42`, `#hot`, a quoted `"]#"`). At the start of a line,
 * after an endpoint, or after attributes it is a comment, and the caller is told so.
 */
function bareHash(line: string, warn: (message: string, hint: string) => void): string {
  if (!line.includes('#')) return line;
  const whole = /^\s*(#\S.*?)\s*$/.exec(line);
  if (whole && outsideQuotes(line, line.indexOf('#'))) {
    warn(`'${whole[1]}' is read as a comment`, "write '# note' with a space, or quote it if it is a node");
    return '';
  }
  // A `#word` comment sits after whitespace. `#` glued to a quoted label (`"]#"`) stays text.
  let s = line;
  const afterAttr = /^(.*\])\s+(#\S+)\s*$/.exec(s);
  if (afterAttr && outsideQuotes(s, s.lastIndexOf(afterAttr[2]))) {
    warn(`'${afterAttr[2]}' after the attributes is read as a comment`, "write '# note' with a space, or move the text into the label");
    s = afterAttr[1];
  }
  if (!s.includes(':')) {
    const trail = /^(.*\S)\s+(#\S+)\s*$/.exec(s);
    if (trail && outsideQuotes(s, s.lastIndexOf(trail[2])) && /->|<-|→|←|↔/.test(trail[1])) {
      warn(`'${trail[2]}' after the endpoint is read as a comment`, "write '# note' with a space; '#42' inside a label is kept");
      s = trail[1];
    }
  }
  return s;
}

/** First `:` outside quotes and brackets, or -1. That colon starts label text on a node, edge, note or group. */
function topLevelColon(s: string): number {
  let q = false, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && !escaped(s, i)) q = false; continue; }
    if (c === '"') { q = true; continue; }
    if (c === '[' || c === '(' || c === '{') depth++;
    else if (c === ']' || c === ')' || c === '}') depth = Math.max(0, depth - 1);
    else if (c === ':' && depth === 0) return i;
  }
  return -1;
}

function quoteOpenAt(s: string, index: number): boolean {
  let q = false;
  for (let i = 0; i < index; i++) if (s[i] === '"' && !escaped(s, i)) q = !q;
  return q;
}

/** A group or subgraph whose body is a free title (`group Login → Dashboard`), not `id` or `id [attrs]`. */
function isGroupFreeTitle(body: string): boolean {
  const m = /^(?:group|subgraph)\s+([\s\S]+)$/i.exec(body.trim());
  if (!m) return false;
  const rest = m[1].trim().replace(/\{\s*$/, '').trim();
  if (/^[A-Za-z0-9_][\w.-]*$/.test(rest)) return false;
  if (/^[A-Za-z0-9_][\w.-]*\s+\[/.test(rest)) return false;
  return true;
}

/** True when `before: after` is a setting (`direction: right`), so a trailing `;` ends the statement. */
function isMetaValue(before: string, after: string, intent: boolean): boolean {
  if (!/^[A-Za-z]+$/.test(before)) return false;
  const key = before.toLowerCase();
  if (!(META_KEYS as readonly string[]).includes(key)) return false;
  if (PLAN_KEYS.includes(key) && !intent) return false;
  const shaped = /\[[^\]]*\]/.test(after) || /\s\|\s/.test(after);
  if ((key === 'intent' || key === 'goal' || key === 'consumers') && shaped) return false;
  return true;
}

/**
 * Rewrite unicode arrows that are edge tokens (`a → b`, `a ← b`, `a ↔ b`, including a Mermaid `→|label|`)
 * and drop one statement-ending `;`. Arrows and semicolons inside quotes, brackets, or the label after `:`
 * stay as written, as do arrows in a group title. A `;` after attributes, after a finished quoted label,
 * or on a setting (`direction: right;`) still ends the statement.
 */
function normaliseSyntax(s: string, intent: boolean): string {
  const structural = /^(?:group|subgraph)\b/i.test(s);
  let out = '';
  let q = false, depth = 0, labelled = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { out += c; if (c === '"' && !escaped(s, i)) q = false; continue; }
    if (c === '"') { q = true; out += c; continue; }
    if (c === '[' || c === '(' || c === '{') { depth++; out += c; continue; }
    if (c === ']' || c === ')' || c === '}') { depth = Math.max(0, depth - 1); out += c; continue; }
    if (!labelled && depth === 0 && c === ':') { labelled = true; out += c; continue; }
    if (!structural && !labelled && depth === 0 && (c === '→' || c === '←' || c === '↔')) {
      out += c === '→' ? '->' : c === '←' ? '<-' : '<->';
      if (s[i + 1] === '|') {
        out += '|';
        i++; // the opening pipe; the loop copies the label and the closing pipe
        let pq = false;
        while (++i < s.length) {
          const d = s[i];
          out += d;
          if (d === '"' && !escaped(s, i)) pq = !pq;
          else if (!pq && d === '|') break;
        }
      }
      continue;
    }
    out += c;
  }
  return stripStatementSemi(out, intent);
}

/** Drop a trailing `;` that ends the statement. A `;` that is part of label text stays. */
function stripStatementSemi(s: string, intent: boolean): string {
  if (!s.endsWith(';') || quoteOpenAt(s, s.length - 1)) return s;
  const body = s.slice(0, -1);
  const colon = topLevelColon(body);
  if (colon < 0) return isGroupFreeTitle(body) ? s : body;
  const after = body.slice(colon + 1);
  const trimmed = after.trim();
  if (trimmed === '') return body;
  if (splitAttrs(after).attrs !== undefined) return body;
  if (trimmed.length >= 2 && trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"' && !escaped(trimmed, trimmed.length - 1)) return body;
  if (isMetaValue(body.slice(0, colon).trim(), after, intent)) return body;
  return s;
}

/** Splits `text [a, b=c]` into text and attr list; only when '[' is preceded by whitespace. */
function splitAttrs(text: string): { text: string; attrs?: string } {
  const t = text.trimEnd();
  if (!t.endsWith(']')) return { text: t };
  let depth = 0, q = false;
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i];
    if (c === '"' && !escaped(t, i)) q = !q;
    if (q) continue;
    if (c === ']') depth++;
    else if (c === '[' && --depth === 0) {
      if (i === 0 || /\s/.test(t[i - 1])) return { text: t.slice(0, i).trimEnd(), attrs: t.slice(i + 1, -1) };
      return { text: t };
    }
  }
  return { text: t };
}

const MERMAID_SHAPE: [RegExp, Shape][] = [
  [/^([\w.-]+)\(\[(.*)\]\)$/, 'pill'],
  [/^([\w.-]+)\[\((.*)\)\]$/, 'cylinder'],
  [/^([\w.-]+)\(\((.*)\)\)$/, 'circle'],
  [/^([\w.-]+)\{\{(.*)\}\}$/, 'hexagon'],
  [/^([\w.-]+)\[(.*)\]$/, 'box'],
  [/^([\w.-]+)\((.*)\)$/, 'round'],
  [/^([\w.-]+)\{(.*)\}$/, 'diamond'],
  [/^([\w.-]+)>(.*)\]$/, 'note'],
];

function parseEndpoint(raw: string): Endpoint {
  const t = raw.trim();
  if (t.startsWith('"')) {
    const label = unquote(t);
    // a quoted valid id (used to escape reserved words) is just an id
    return ID_RE.test(label) ? { id: label, explicit: false } : { id: slug(label), label, explicit: true };
  }
  for (const [re, shape] of MERMAID_SHAPE) {
    const m = re.exec(t);
    if (m) return { id: m[1], label: unquote(m[2]), shape, explicit: true };
  }
  if (ID_RE.test(t)) return { id: t, explicit: false };
  return { id: slug(t), label: t, explicit: false };
}

interface Tok { kind: 'text' | 'arrow' | 'colon'; text: string; arrow?: ArrowTok; pos: number }

/** Top-level tokenizer: splits on arrows and the first colon, respecting quotes and brackets. */
function tokenize(line: string): Tok[] {
  const toks: Tok[] = [];
  let cur = '', start = 0, depth = 0, q = false;
  const flush = () => { toks.push({ kind: 'text', text: cur, pos: start }); cur = ''; };
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (q) { cur += c; if (c === '"' && !escaped(line, i)) q = false; i++; continue; }
    if (c === '"') { q = true; cur += c; i++; continue; }
    if ('[({'.includes(c)) depth++;
    else if ('])}'.includes(c)) depth = Math.max(0, depth - 1);
    if (depth === 0) {
      if (c === ':') {
        flush();
        toks.push({ kind: 'colon', text: line.slice(i + 1), pos: i });
        return toks;
      }
      if (c === '-' || c === '<' || c === '=' || c === '.') {
        ARROW_RE.lastIndex = i;
        const m = ARROW_RE.exec(line);
        const a = m && parseArrow(m[0]);
        if (a && m) {
          flush();
          let j = i + m[0].length;
          // mermaid pipe label: -->|text|
          if (line[j] === '|') {
            const k = line.indexOf('|', j + 1);
            if (k > 0) { a.label = unquote(line.slice(j + 1, k)); j = k + 1; }
          }
          toks.push({ kind: 'arrow', text: m[0], arrow: a, pos: i });
          i = j; start = j;
          continue;
        }
      }
    }
    cur += c; i++;
  }
  flush();
  return toks;
}

function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', depth = 0, q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && !escaped(text, i)) q = !q;
    if (!q) {
      if ('[({'.includes(c)) depth++;
      else if ('])}'.includes(c)) depth--;
      else if (c === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    }
    cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

export function parseOps(text: string, mode: Mode = 'doc', known?: Doc): ParseResult {
  const ops: Op[] = [];
  // label -> id, so `Web App -> api` reuses a node declared as `web: Web App`
  const byLabel = new Map<string, string>();
  if (known) for (const n of known.nodes.values()) byLabel.set(n.label.toLowerCase(), n.id);
  const resolve = (e: Endpoint): Endpoint => {
    if (e.explicit || e.label === undefined) return e;
    const id = byLabel.get(e.label.toLowerCase());
    return id ? { id, explicit: false } : e;
  };
  // Quoted text that is not itself an id is slugged. Two different sources must not become one id (and a self-loop).
  const assigned = new Map<string, string>();
  const owner = new Map<string, string>();
  const showKey = (k: string) => k.slice(k.indexOf(':') + 1);
  const adopt = (raw: string, warn?: (message: string, hint?: string) => void): Endpoint => {
    const e0 = parseEndpoint(raw);
    const e = resolve(e0);
    if (e.id !== e0.id) return e;
    const t = raw.trim();
    const quoted = t.startsWith('"');
    const inner = quoted ? unquote(t) : t;
    const slugged = (quoted && !ID_RE.test(inner)) || (!quoted && !e.shape && !ID_RE.test(t));
    const key = slugged ? 's:' + inner : 'id:' + e.id;
    const prev = assigned.get(key);
    if (prev) return { ...e, id: prev };
    let id = e.id;
    const held = owner.get(id);
    if (held && held !== key) {
      const base = id || 'n';
      let n = 2;
      while (owner.has(base + '_' + n) || nodeIds.has(base + '_' + n) || groupIds.has(base + '_' + n)) n++;
      const next = base + '_' + n;
      warn?.(`'${showKey(key)}' and '${showKey(held)}' would share the id '${id}'; '${showKey(key)}' is '${next}'`, 'rename one of them so each source id stays distinct');
      id = next;
    }
    assigned.set(key, id);
    owner.set(id, key);
    return { ...e, id };
  };
  if (known) {
    for (const id of known.nodes.keys()) { owner.set(id, 'id:' + id); assigned.set('id:' + id, id); }
    for (const id of known.groups.keys()) if (!owner.has(id)) { owner.set(id, 'id:' + id); assigned.set('id:' + id, id); }
  }
  const remember = (op: Op) => { if (op.op === 'put_node' && op.label !== undefined && !op.implicit) byLabel.set(op.label.toLowerCase(), op.id); };
  const diagnostics: Diagnostic[] = [];
  const nodeIds = new Set<string>(known ? known.nodes.keys() : []);
  const groupIds = new Set<string>(known ? known.groups.keys() : []);
  const declared = new Map<string, string | undefined>();
  // Ids declared in this text. A patch's base labels are not "declared again" when the patch changes them (`~ db: Postgres 16`).
  const declaredHere = new Set<string>();
  if (known) for (const n of known.nodes.values()) declared.set(n.id, n.label);
  const edgeCount = new Map<string, number>();
  const stack: string[] = [];
  const frames = new Set<string>();
  const frameKind = new Map<string, string>(), frameParent = new Map<string, string | undefined>();
  const used = new Set<string>(known ? [...known.nodes.keys(), ...known.groups.keys()] : []);
  let sequence = known?.meta.type === 'sequence';
  // planning keys are settings only once the diagram names an intent (in a patch: the diagram it edits, or the patch)
  let intent = !!known?.meta.intent;
  let sawPlanBeforeIntent = false;
  if (known) for (const id of known.edges.keys()) {
    const m = /^(.*)#(\d+)$/.exec(id);
    const key = m?.[1] ?? id;
    edgeCount.set(key, Math.max(edgeCount.get(key) ?? 0, m ? +m[2] : 1));
  }
  let lastEdge = known ? [...known.edges.keys()].pop() : undefined;
  const fresh = (prefix: string) => { let k = 1; while (used.has(prefix + k)) k++; used.add(prefix + k); return prefix + k; };
  const nodeGroup = () => { for (let i = stack.length - 1; i >= 0; i--) if (!frames.has(stack[i])) return stack[i]; return undefined; };
  const frameTop = () => (stack.length && frames.has(stack[stack.length - 1]) ? stack[stack.length - 1] : undefined);
  let lineNo = 1;
  const push = (op: Op) => { ops[ops.length] = { ...op, row: lineNo }; };
  const openFrame = (kind: string, body: string, parent: string | undefined) => {
    const ci = body.indexOf(':');
    let id: string | undefined, label = body.trim();
    if (ci > 0 && ID_RE.test(body.slice(0, ci).trim())) { id = body.slice(0, ci).trim(); label = body.slice(ci + 1).trim(); }
    id ??= fresh(kind);
    used.add(id); frames.add(id); frameKind.set(id, kind); frameParent.set(id, parent); groupIds.add(id);
    const op: Extract<Op, { op: 'put_group' }> = { op: 'put_group', id, label: unquote(label), style: { frame: kind } };
    if (parent) op.parent = parent;
    push(op);
    stack.push(id);
  };
  let base: string | undefined;
  const lines = text.split(/\r?\n/);
  /** Mermaid classDef name -> style */
  const classDefs = new Map<string, Record<string, string>>();

  for (let ln = 0; ln < lines.length; ln++) {
    lineNo = ln + 1;
    const err = (message: string, hint?: string, severity: Diagnostic['severity'] = 'error') =>
      diagnostics.push({ line: lineNo, col: 1, severity, message, hint });
    let s = stripComment(lines[ln]).trim();
    if (s) s = bareHash(s, (message, hint) => diagnostics.push({ line: lineNo, col: 1, severity: 'warning', message, hint })).trim();
    if (!s) continue;

    // --- headers and structure ---
    if (s.startsWith('@base')) { base = s.slice(5).trim(); continue; }
    const mh = /^(graph|flowchart)\b\s*(\w+)?\s*;?$/i.exec(s);
    if (mh) { if (mh[2]) setDirection(mh[2], ops, err, lineNo); continue; }
    // Mermaid styling (style ID css / classDef NAME css / class ID1,ID2 NAME): colours become the nearest role
    const warn = (message: string, hint?: string) => err(message, hint, 'warning');
    const mst = /^style\s+([\w-]+)\s+(.+?);?$/.exec(s);
    if (mst) { const style = mermaidStyle(mst[2], warn); if (Object.keys(style).length) push({ op: 'put_node', id: mst[1], style }); continue; }
    const mcd = /^classDef\s+([\w-]+(?:\s*,\s*[\w-]+)*)\s+(.+?);?$/.exec(s);
    if (mcd) { const style = mermaidStyle(mcd[2], warn); for (const n of mcd[1].split(',')) classDefs.set(n.trim(), style); continue; }
    const mcl = /^class\s+([\w-]+(?:\s*,\s*[\w-]+)*)\s+([\w-]+);?$/.exec(s);
    if (mcl) {
      const style = classDefs.get(mcl[2]);
      if (!style) { warn(`unknown class '${mcl[2]}'`, 'define it first with classDef'); continue; }
      if (Object.keys(style).length) for (const id of mcl[1].split(',')) push({ op: 'put_node', id: id.trim(), style: { ...style } });
      continue;
    }
    if (IGNORED_MERMAID.test(s)) { err(`ignored unsupported statement '${s.split(/\s/)[0]}'`, undefined, 'warning'); continue; }
    // --- sequence frames: loop/alt/opt/par/critical/break { ... } else|and ... { ... } ---
    const mcont = /^\}?\s*(else|and)\b\s*(.*?)\s*\{?$/i.exec(s);
    if (mcont && (s.startsWith('}') || /^(else|and)\b/i.test(s)) && frameTop()) {
      const prev = stack.pop()!;
      // `else`/`and` sections belong to the frame that opened the first section
      const owner = frameKind.get(prev) === 'else' || frameKind.get(prev) === 'and' ? frameParent.get(prev) : prev;
      openFrame(mcont[1].toLowerCase(), mcont[2], owner);
      continue;
    }
    const mframe = /^(loop|alt|opt|par|critical|break)\s+(.*?)\s*\{$/i.exec(s);
    if (mframe) { openFrame(mframe[1].toLowerCase(), mframe[2], frameTop()); continue; }
    if (s === '}' || s === 'end') {
      if (!stack.length) err(`unmatched '${s}'`); else stack.pop();
      continue;
    }

    let del = false, adding = false;
    if (s.startsWith('- ')) {
      if (mode === 'doc') { err("'-' (delete) is only valid in patches"); continue; }
      del = true; s = s.slice(2).trim();
    } else if (s.startsWith('+ ')) { adding = true; s = s.slice(2).trim(); }
    else if (s.startsWith('~ ')) s = s.slice(2).trim();
    // Arrows and a trailing ';' are syntax only outside label text. `a → b` is an edge; `a: Login → Dashboard`
    // and `a -> b: SELECT 1;` keep the characters in the label. Quoted text is left untouched either way.
    s = normaliseSyntax(s, intent);

    // --- sticky notes: note [id] on|over|left of|right of|above|below <targets>: text [attrs] ---
    const mn = NOTE_RE.exec(s);
    if (mn) {
      const targets = splitTop(mn[3], ',').map(t => adopt(t, (m, h) => err(m, h, 'warning')).id);
      if (del) { if (mn[1]) push({ op: 'del_node', id: mn[1] }); else err('delete a note by its id', "write '- <note id>'"); continue; }
      const sp = splitAttrs(mn[4]);
      const id = mn[1] ?? fresh('note');
      used.add(id);
      const style: Record<string, string | null> = { pin: targets.join(',') };
      const side = NOTE_SIDES[mn[2].toLowerCase().replace(/\s+/g, ' ')];
      if (side) style.side = side;
      if (sequence && lastEdge && (mode === 'doc' || !mn[1])) style.after = lastEdge;
      // the frame the note is lexically inside; a note after the closing brace stays outside it
      const noteFrame = frameTop();
      if (noteFrame) style.in = noteFrame;
      const op: Extract<Op, { op: 'put_node' }> = { op: 'put_node', id, label: unquote(sp.text), shape: 'note', style };
      const g = nodeGroup();
      if (g) op.group = g;
      if (sp.attrs) applyAttrs(sp.attrs, op, err, 'node');
      nodeIds.add(id);
      push(op);
      continue;
    }

    // --- groups ---
    const mg = /^(group|subgraph)\s+(.*)$/i.exec(s);
    if (mg) {
      let body = mg[2].trim();
      const block = body.endsWith('{') || mg[1].toLowerCase() === 'subgraph';
      body = body.replace(/\{$/, '').trim();
      const { text: gt, attrs } = splitAttrs(body);
      let id: string, label: string | undefined;
      const ci = gt.indexOf(':');
      if (ci > 0) {
        id = gt.slice(0, ci).trim(); label = unquote(gt.slice(ci + 1));
        if (!ID_RE.test(id)) id = adopt(id, (m, h) => err(m, h, 'warning')).id;
      } else { const e = adopt(gt, (m, h) => err(m, h, 'warning')); id = e.id; label = e.label; }
      if (!ID_RE.test(id)) { err(`invalid group id '${id}'`, `use something like '${slug(id)}'`); continue; }
      if (del) { push({ op: 'del_group', id }); nodeIds.delete(id); groupIds.delete(id); continue; }
      if (nodeIds.has(id)) { err(`'${id}' is already a node`, 'node and group ids must differ'); continue; }
      used.add(id);
      groupIds.add(id);
      const op: Extract<Op, { op: 'put_group' }> = { op: 'put_group', id };
      if (label !== undefined) op.label = label;
      if (stack.length) op.parent = stack[stack.length - 1];
      const asked: [string, string][] = [];
      if (attrs) for (const a of splitTop(attrs, ',').flatMap(x => (x.includes('=') ? [x] : x.trim().split(/\s+/).filter(Boolean)))) {
        const [k, v] = a.split('=').map(x => x.trim());
        if (k === 'parent') op.parent = v || null;
        else if (COLOUR_KEYS.has(k) && v !== undefined) { if (v === '') (op.style ??= {})[k] = null; else asked.push([k, v]); }
        else if (v === '' && STYLE_KEYS.has(k)) (op.style ??= {})[k] = null;
        else if (k === 'frame' && v) { (op.style ??= {}).frame = v; frames.add(id); }
        else if (v === undefined && ROLE_ALIASES[k.toLowerCase()]) (op.style ??= {}).role = ROLE_ALIASES[k.toLowerCase()];
        else if (v === undefined && FLAGS.has(k.toLowerCase())) (op.style ??= {})[k.toLowerCase()] = 'true';
        else if (v === undefined && k[0] === '-' && FLAGS.has(k.slice(1).toLowerCase())) (op.style ??= {})[k.slice(1).toLowerCase()] = null;
        else if (v === undefined) err(`unknown group flag '${k}'`, 'groups take a role (external, infra, compute, storage, api, error), dashed, highlight, or parent=<id>');
        else if (k === 'role' && v && !ROLE_ALIASES[v.toLowerCase()]) err(`unknown role '${v}'`, `use one of: external, infra, compute, storage, api, error`);
        else (op.style ??= {})[k] = k === 'role' && v ? ROLE_ALIASES[v.toLowerCase()] : v || null;
      }
      if (asked.length) colourToRole(asked, (op.style ??= {}), (m, h) => err(m, h, 'warning'));
      push(op);
      if (block) stack.push(id);
      continue;
    }

    // --- meta ---
    // `key: value`, or bare `direction LR`; `title -> x` stays an edge to a node named title
    const mm = /^([A-Za-z]+)\s*(?:(?::|=(?![=>]))\s*(.*)|\s+(\w+)|)$/.exec(s);
    const metaKey = mm?.[1].toLowerCase();
    const metaRaw = mm ? (mm[2] ?? mm[3] ?? '') : '';
    // `intent: Classify [compute]` is a node whose id is a meta word. A real setting has no role and no description.
    const shapedLikeNode = /\[[^\]]*\]/.test(metaRaw) || /\s\|\s/.test(metaRaw);
    const softMeta = metaKey === 'intent' || metaKey === 'goal' || metaKey === 'consumers';
    if (mm && PLAN_KEYS.includes(metaKey!) && !intent && !del) sawPlanBeforeIntent = true;
    if (mm && (META_KEYS as readonly string[]).includes(metaKey!) && (mm[2] !== undefined || mm[3] !== undefined || del)
      && (!PLAN_KEYS.includes(metaKey!) || (intent && (mm[2] !== undefined || del)))
      && !(softMeta && shapedLikeNode && !del)) {
      const key = mm[1].toLowerCase(), val = mm[2] ?? mm[3] ?? '';
      if (del) { push({ op: 'set_meta', key, value: null }); continue; }
      const value = unquote(val);
      if (key === 'direction') setDirection(val, ops, err, lineNo);
      else {
        if (key === 'type' && value && !KNOWN_TYPES.has(value)) err(`unknown type '${value}'`, 'use flowchart, state, sequence, or a chart: pack, treemap, sunburst, sankey, force, density, voronoi, heatmap, heatgraph, bubbles', 'warning');
        if (key === 'theme' && value && !KNOWN_THEMES.has(value)) err(`unknown theme '${value}'`, 'use light or dark', 'warning');
        if (key === 'spacing' && value && value !== 'compact' && value !== 'loose') err(`unknown spacing '${value}'`, 'use compact or loose', 'warning');
        if (key === 'color' && value && value !== 'in' && value !== 'out' && value !== 'total') err(`unknown color '${value}'`, 'use in, out or total', 'warning');
        push({ op: 'set_meta', key, value });
      }
      if (key === 'type') sequence = value === 'sequence';
      if (key === 'intent') {
        if (sawPlanBeforeIntent && !del) err('intent: must come before task:, check:, needs:, owns:, covers: and repo:', 'move the intent: line above those settings');
        intent = !del && !!value;
      }
      continue;
    }

    // --- deletes ---
    if (del) {
      const raw = RAW_EDGE_ID.exec(s.replace(/\s+/g, ''));
      if (raw) { push({ op: 'del_edge', id: s.replace(/\s+/g, '') }); continue; }
      const toks = tokenize(s);
      if (toks.some(t => t.kind === 'arrow')) {
        const ends = toks.filter(t => t.kind === 'text');
        const arrows = toks.filter(t => t.kind === 'arrow');
        for (let k = 0; k < arrows.length; k++)
          for (const a of splitTop(ends[k].text, ','))
            for (const b of splitTop(ends[k + 1]?.text ?? '', ',')) {
              let f = adopt(a, (m, h) => err(m, h, 'warning')).id, t = adopt(b, (m, h) => err(m, h, 'warning')).id;
              if (arrows[k].arrow!.reverse) [f, t] = [t, f];
              push({ op: 'del_edge', id: `${f}->${t}` });
            }
      } else for (const part of splitTop(s, ',')) {
        const id = adopt(part, (m, h) => err(m, h, 'warning')).id;
        push({ op: 'del_node', id });
        nodeIds.delete(id);
        groupIds.delete(id);
      }
      continue;
    }

    const group = nodeGroup();
    const frame = frameTop();
    const toks = tokenize(s);
    const firstArrow = toks.findIndex(t => t.kind === 'arrow');

    // --- node statement ---
    if (firstArrow < 0) {
      const colon = toks.find(t => t.kind === 'colon');
      let id: string, label: string | undefined, shape: Shape | undefined, attrs: string | undefined;
      if (colon) {
        const idPart = toks[0].text.trim();
        const sp = splitAttrs(colon.text);
        attrs = sp.attrs;
        label = unquote(sp.text);
        const e = adopt(idPart, (m, h) => err(m, h, 'warning'));
        id = e.id; shape = e.shape;
        const quotedId = idPart.startsWith('"') && ID_RE.test(id);
        if (!ID_RE.test(idPart) && !e.explicit && !quotedId) err(`'${idPart}' is not a valid id`, `ids use letters, digits, _ . - ; try '${slug(idPart)}'`, 'warning');
      } else {
        const sp = splitAttrs(s);
        attrs = sp.attrs;
        const e = adopt(sp.text, (m, h) => err(m, h, 'warning'));
        id = e.id; label = e.label; shape = e.shape;
        if (label !== undefined && !e.explicit && byLabel.has(label.toLowerCase())) { id = byLabel.get(label.toLowerCase())!; label = undefined; }
      }
      if (groupIds.has(id)) { err(`'${id}' is already a group`, 'node and group ids must differ'); continue; }
      if (label !== undefined && declaredHere.has(id) && declared.get(id) !== undefined && declared.get(id) !== label)
        err(`'${id}' is declared again; the later label replaces '${declared.get(id)}'`, 'keep one declaration per id', 'warning');
      const op: Extract<Op, { op: 'put_node' }> = { op: 'put_node', id };
      if (label !== undefined) op.label = label;
      if (shape) op.shape = shape;
      if (group) op.group = group;
      if (attrs) applyAttrs(attrs, op, err, 'node');
      push(op);
      used.add(id);
      nodeIds.add(id);
      if (label !== undefined) { declared.set(id, label); declaredHere.add(id); }
      remember(op);
      continue;
    }

    // --- edge statement ---
    let edgeLabel: string | null | undefined;
    let edgeAttrs: string | undefined;
    const colon = toks.find(t => t.kind === 'colon');
    if (colon) {
      const sp = splitAttrs(colon.text);
      edgeAttrs = sp.attrs;
      edgeLabel = sp.text.trim() === '' ? (mode === 'patch' ? null : undefined) : unquote(sp.text);
    }
    const ends = toks.filter(t => t.kind === 'text');
    const arrows = toks.filter(t => t.kind === 'arrow').map(t => t.arrow!);
    if (!colon) {
      const sp = splitAttrs(ends[ends.length - 1].text);
      ends[ends.length - 1] = { ...ends[ends.length - 1], text: sp.text };
      edgeAttrs = sp.attrs;
    }
    if (ends.length !== arrows.length + 1 || ends.some(e => !e.text.trim())) {
      err('edge is missing an endpoint', "write edges as 'a -> b' or 'a -> b: label'");
      continue;
    }
    if (colon && ends.some(e => /\s\[/.test(e.text))) {
      err('attributes go after the label', "write 'a -> b: label [dashed]', not 'a -> b [dashed]: label'");
      continue;
    }
    // `a -> b#2` addresses the second a->b edge (sequence messages repeat pairs)
    let nth: string | undefined;
    const lastEnd = ends[ends.length - 1];
    const mnth = /^(.*?)#(\d+)\s*$/.exec(lastEnd.text);
    if (mnth && !mnth[1].includes(',')) { nth = mnth[2]; ends[ends.length - 1] = { ...lastEnd, text: mnth[1] }; }
    const groups = ends.map(e => splitTop(e.text, ',').map(x => adopt(x, (m, h) => err(m, h, 'warning'))));
    for (const g of groups) for (const e of g) {
      if (!e.explicit && !nodeIds.has(e.id) && !groupIds.has(e.id) && known && !known.nodes.has(e.id) && !known.groups.has(e.id)) {
        const guess = closest(e.id, [...known.nodes.keys(), ...known.groups.keys()]);
        if (guess) err(`'${e.id}' is not in the diagram; a new node was created`, `did you mean '${guess}'?`, 'warning');
      }
      if (groupIds.has(e.id)) { err(`'${e.id}' is a group; edges connect nodes`, 'draw the edge to a node inside the group'); continue; }
      const op: Extract<Op, { op: 'put_node' }> = { op: 'put_node', id: e.id };
      // A quoted id used again on an edge is a reference. It must not replace the declared label with the source text.
      const reference = declared.has(e.id) && !e.shape;
      if (e.label !== undefined && !reference) op.label = e.label;
      if (e.shape) op.shape = e.shape;
      if (!e.explicit || reference) op.implicit = true;
      if (group) op.group = group;
      push(op);
      used.add(e.id);
      nodeIds.add(e.id);
      if (e.explicit) remember(op);
      else if (e.label !== undefined) byLabel.set(e.label.toLowerCase(), e.id);
    }
    for (let k = 0; k < arrows.length; k++) {
      const a = arrows[k];
      const last = k === arrows.length - 1;
      for (const f of groups[k]) for (const t of groups[k + 1]) {
        const [from, to] = a.reverse ? [t.id, f.id] : [f.id, t.id];
        if (groupIds.has(from) || groupIds.has(to)) continue;
        const key = `${from}->${to}`;
        let id = key;
        if (nth && last && nth !== '1') { id = `${key}#${nth}`; edgeCount.set(key, Math.max(edgeCount.get(key) ?? 0, +nth)); }
        else if (mode === 'doc' || (sequence && adding && last && (edgeCount.get(key) ?? 0) > 0 && !nth)) {
          const n = (edgeCount.get(key) ?? 0) + 1;
          edgeCount.set(key, n);
          if (n > 1) id = `${key}#${n}`;
          if (adding && n > 1) err(`'${key}' already exists; added ${id} instead of changing it`, `write '${from} -> ${to}#${n}' to add another message, or '~ ${from} -> ${to}' to change the existing one`, 'warning');
        }
        const op: Extract<Op, { op: 'put_edge' }> = { op: 'put_edge', id, from, to, line: a.line, arrow: a.arrow };
        const lbl = a.label ?? (last ? edgeLabel : undefined);
        if (lbl !== undefined) op.label = lbl;
        if (edgeAttrs && last) applyAttrs(edgeAttrs, op, err, 'edge');
        if (frame && op.style?.in === undefined) (op.style ??= {}).in = frame;
        push(op);
        lastEdge = id;
      }
    }
  }
  if (stack.length) diagnostics.push({ line: lines.length, col: 1, severity: 'error', message: `unclosed group '${stack[stack.length - 1]}'`, hint: "close it with '}'" });
  return { ops, diagnostics, base };
}

function setDirection(v: string, ops: Op[], err: (m: string, h?: string) => void, row: number) {
  const d = DIRECTION_ALIASES[v.trim().toLowerCase()];
  if (d) ops.push({ op: 'set_meta', key: 'direction', value: d, row });
  else err(`unknown direction '${v.trim()}'`, 'use down, right, up or left');
}

function applyAttrs(
  attrs: string,
  op: Extract<Op, { op: 'put_node' | 'put_edge' }>,
  err: (m: string, h?: string, severity?: Diagnostic['severity']) => void,
  kind: 'node' | 'edge',
) {
  // bare words may also be space-separated: [pill compute] == [pill, compute]
  const parts = splitTop(attrs, ',').flatMap(a => (a.includes('=') ? [a] : a.trim().split(/\s+/).filter(Boolean)));
  const asked: [string, string][] = [];
  for (const a of parts) {
    const eq = a.indexOf('=');
    if (eq >= 0) {
      const k = a.slice(0, eq).trim(), v = unquote(a.slice(eq + 1));
      if (k === 'group' && op.op === 'put_node') { op.group = v || null; continue; }
      if (k === 'shape' && op.op === 'put_node') { setShape(v, op, err); continue; }
      if (k === 'role') {
        if (v && !ROLE_ALIASES[v.toLowerCase()]) { err(`unknown role '${v}'`, 'use one of: external, infra, compute, storage, api, error'); continue; }
        (op.style ??= {}).role = v ? ROLE_ALIASES[v.toLowerCase()] : null;
        continue;
      }
      // `~ a [fill=]` clears a colour stored before colours became roles
      if (COLOUR_KEYS.has(k)) { if (v === '') (op.style ??= {})[k] = null; else asked.push([k, v]); continue; }
      if (!STYLE_KEYS.has(k)) err(`unknown attribute '${k}'`, closest(k, STYLE_KEYS) ? `did you mean '${closest(k, STYLE_KEYS)}'?` : undefined);
      (op.style ??= {})[k] = v === '' ? null : v;
      continue;
    }
    const w = a.trim().toLowerCase();
    if (kind === 'edge' && (w === 'dashed' || w === 'dotted')) { (op as any).line = 'dashed'; continue; }
    if (kind === 'edge' && (w === 'thick' || w === 'solid')) { (op as any).line = w; continue; }
    if (kind === 'node' && SHAPE_ALIASES[w]) { setShape(w, op as any, err); continue; }
    if (ROLE_ALIASES[w]) { (op.style ??= {}).role = ROLE_ALIASES[w]; continue; }
    if (FLAGS.has(w)) { (op.style ??= {})[w] = 'true'; continue; }
    if (w[0] === '-' && FLAGS.has(w.slice(1))) { (op.style ??= {})[w.slice(1)] = null; continue; } // ~ api [-highlight]
    const options = kind === 'node' ? [...Object.keys(SHAPE_ALIASES), ...FLAGS, ...Object.keys(ROLE_ALIASES)] : [...FLAGS, ...Object.keys(ROLE_ALIASES)];
    const c = closest(w, options);
    err(`unknown ${kind === 'node' ? 'shape or flag' : 'flag'} '${w}'`, c ? `did you mean '${c}'?` : undefined);
  }
  if (asked.length) colourToRole(asked, (op.style ??= {}), (m, h) => err(m, h, 'warning'));
}

function setShape(v: string, op: Extract<Op, { op: 'put_node' }>, err: (m: string, h?: string) => void) {
  const sh = SHAPE_ALIASES[v.toLowerCase()];
  if (sh) op.shape = sh;
  else { const c = closest(v, Object.keys(SHAPE_ALIASES)); err(`unknown shape '${v}'`, c ? `did you mean '${c}'?` : undefined); }
}

const FRAME_DRAW = new Set(['loop', 'alt', 'opt', 'par', 'critical', 'break']);

/** Parse a full document. Never throws; check `diagnostics`. */
export function parse(text: string): { doc: Doc; diagnostics: Diagnostic[] } {
  const { ops, diagnostics } = parseOps(text, 'doc');
  const doc = emptyDoc();
  for (const p of apply(doc, ops)) {
    const at = /^line (\d+): ([\s\S]*)$/.exec(p);
    diagnostics.push({ line: at ? Number(at[1]) : 1, col: 1, severity: 'error', message: at ? at[2] : p });
  }
  for (const n of doc.nodes.values()) {
    if (n.shape !== 'note' || !n.style?.pin) continue;
    const missing = n.style.pin.split(',').map(t => t.trim()).filter(id => id && !doc.nodes.has(id));
    if (missing.length) diagnostics.push({ line: lineOf(n), col: 1, severity: 'warning', message: `note target '${missing.join(', ')}' does not exist`, hint: 'pin a note to a node id' });
  }
  if (doc.meta.focus) {
    const focus = ops.filter(o => o.op === 'set_meta' && o.key === 'focus').pop();
    const line = focus && focus.op === 'set_meta' ? focus.row ?? 1 : 1;
    for (const id of doc.meta.focus.split(',').map(s => s.trim()).filter(Boolean))
      if (!doc.nodes.has(id) && !doc.groups.has(id))
        diagnostics.push({ line, col: 1, severity: 'warning', message: `focus target '${id}' does not exist`, hint: 'name a node or group id' });
  }
  for (const g of doc.groups.values()) {
    if (!g.style?.frame || !FRAME_DRAW.has(g.style.frame)) continue;
    const drawn = [...doc.edges.values()].some(e => e.style?.in === g.id) || [...doc.groups.values()].some(c => c.parent === g.id && c.style?.frame);
    if (!drawn) diagnostics.push({ line: lineOf(g), col: 1, severity: 'warning', message: `empty frame '${g.label || g.id}'`, hint: 'a frame with no messages is not drawn' });
  }
  diagnostics.push(...groupIssues(doc));
  return { doc, diagnostics };
}

/** Alias of `parse`, kept for code written against the tree-shaking API. */
export const parseDoc = parse;
