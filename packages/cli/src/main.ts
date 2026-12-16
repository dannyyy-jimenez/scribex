#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  HLC, commit, diffText, emptyDoc, frames, outline, query, parse, parseOps, patchText, print, replay, versionOf,
  planIntent, planSource, planText, PlanError,
  type Commit, type Doc,
} from '@scribex/core';
import { DiagramError, aspectFix, diagnose, directionHint, layout, layoutNotes, membershipOf, quality, readingHints, withBudget, type Direction, type Scene } from '@scribex/layout';
import { headingHeight, renderSvg } from '@scribex/render-svg';
import { toMermaid } from './mermaid.ts';

const HELP = `scribex — diagrams as code that agents can query (also runs as dgm)

  scribex render <file|-> [-o out.png|.svg|.json] [--theme light|dark] [--direction down|right|up|left] [--scale 2] [--plain] [--prev old.json] [--compare old.dgm]
  scribex render <file|-> --mermaid [-o out.mmd]   Mermaid source with the same content (roles as classDef)
  scribex fmt <file> [-w]                 print canonical form (or rewrite in place)
  scribex lint <file> [--json]            syntax diagnostics + layout quality report
  scribex outline <file>                  compact node list for agents
  scribex query <file> impact|depends <id,...> [--avoid ids] [--depth n]    what breaks / what it needs
  scribex query <file> path|between <from,...> <to,...> [--avoid ids]      routes between nodes (ids or groups)
  scribex query <file> cycles                                              loops of mutual dependency
  scribex query <file> - <<'Q'  impact pg / path users pg --avoid auth / cycles  Q   several questions, one per line
                                 patch lines (+ a -> b, - a) between questions are a what-if, in memory only
  scribex plan <dir|file...> [--done a,b] [-o map.dgm|.svg|.png]   check an intent's split and print its parallel waves
  scribex diff <a> <b>                    semantic patch from a to b (with @base guard)
  scribex patch <base> <patch|-> [-o out] [--force]
  scribex commit <log.jsonl> <patch|-> [--actor name] [-m msg]   append to an op log
  scribex replay <log.jsonl> [--at key|--step n] [-o out] [--frames dir]
  scribex history <log.jsonl>
`;

const BOOL_FLAGS = new Set(['plain', 'json', 'mermaid', 'force']);
/** A flag value, including a negative number (`--scale -1` must be rejected, not ignored). */
function isFlagValue(n: string | undefined): n is string {
  return n !== undefined && (!n.startsWith('-') || /^-?\d+(\.\d+)?$/.test(n));
}
function args(argv: string[]) {
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--plain') flags[a.slice(2)] = true;
    else if (a.startsWith('--')) {
      const name = a.slice(2), n = argv[i + 1];
      if (!BOOL_FLAGS.has(name) && isFlagValue(n)) { flags[name] = n; i++; }
      else flags[name] = true;
    }
    else if (a === '-o' || a === '-m') flags[a.slice(1)] = argv[++i];
    else if (a === '-w') flags.w = true;
    else pos.push(a);
  }
  return { pos, flags };
}
/**
 * Split one batch line the way a shell splits one command: whitespace separates tokens, and
 * single or double quotes keep a phrase as one token. The quote marks are not part of the token
 * (`impact "my svc"` is the id `my svc`, the same argument a single question receives).
 */
function splitQuoted(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = '';
  for (const c of line) {
    if (q) { if (c === q) q = ''; else cur += c; }
    else if (c === '"' || c === "'") q = c;
    else if (c === ' ' || c === '\t') { if (cur) { out.push(cur); cur = ''; } }
    else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}
const read = (f: string) => {
  try { return f === '-' ? readFileSync(0, 'utf8') : readFileSync(f, 'utf8'); }
  catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') die(`no such file: ${f}`);
    throw e;
  }
};
const die = (m: string): never => { process.stderr.write(m + '\n'); process.exit(1); };
const DIRS = new Set(['down', 'right', 'up', 'left']);
const THEME_NAMES = new Set(['light', 'dark']);
const CHART_TYPES = new Set(['heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi', 'heatgraph']);
const SCALE_MAX = 8;

function directionOf(flags: Record<string, string | true>): Direction | undefined {
  const direction = flags.direction;
  if (direction === undefined) return undefined;
  if (typeof direction !== 'string') return die('--direction needs a value (down, right, up or left)');
  if (!DIRS.has(direction)) return die(`unknown direction '${direction}' (use down, right, up or left)`);
  return direction as Direction;
}
function themeOf(flags: Record<string, string | true>): string | undefined {
  const theme = flags.theme;
  if (theme === undefined) return undefined;
  if (typeof theme !== 'string') return die('--theme needs a value (light or dark)');
  if (!THEME_NAMES.has(theme)) return die(`unknown theme '${theme}' (use light or dark)`);
  return theme;
}
function scaleOf(flags: Record<string, string | true>): number {
  const scale = flags.scale;
  if (scale === undefined) return 2;
  if (scale === true) die('--scale needs a positive number');
  const n = Number(scale);
  if (!Number.isFinite(n) || n <= 0) die(`--scale must be a positive number (got '${scale}')`);
  if (n > SCALE_MAX) die(`--scale ${n} is too large (maximum ${SCALE_MAX})`);
  return n;
}

function gather(text: string): { doc: Doc; diagnostics: ReturnType<typeof parse>['diagnostics'] } {
  const { doc, diagnostics } = parse(text);
  for (const d of diagnose(doc)) if (!diagnostics.some(p => p.line === d.line && p.message === d.message)) diagnostics.push(d);
  return { doc, diagnostics };
}
function showDiags(file: string, diagnostics: ReturnType<typeof parse>['diagnostics']) {
  for (const d of diagnostics) process.stderr.write(`${file}:${d.line}: ${d.severity}: ${d.message}${d.hint ? ` (${d.hint})` : ''}\n`);
}

function load(file: string): Doc {
  const { doc, diagnostics } = gather(read(file));
  showDiags(file, diagnostics);
  if (diagnostics.some(d => d.severity === 'error')) die('Invalid diagram: ' + file);
  return doc;
}

async function emit(scene: Scene, out: string | undefined, flags: Record<string, string | true>) {
  const theme = themeOf(flags);
  if (flags.scale !== undefined) scaleOf(flags);
  if (out?.endsWith('.json')) return writeFileSync(out, JSON.stringify(scene));
  const svg = renderSvg(scene, { theme });
  if (out?.endsWith('.png')) {
    let Resvg: typeof import('@resvg/resvg-js').Resvg;
    try { ({ Resvg } = await import('@resvg/resvg-js')); } catch { die('PNG output needs @resvg/resvg-js: bun add @resvg/resvg-js (or npm install @resvg/resvg-js)'); throw 0; }
    const scale = scaleOf(flags);
    const png = new Resvg(svg, {
      fitTo: { mode: 'zoom', value: scale },
      // Geist for Latin (what layout measures), then bundled fallbacks so CJK, Arabic and emoji
      // are the same on every machine. resvg uses the next font when a glyph is missing.
      font: {
        loadSystemFonts: false, defaultFontFamily: 'Geist', sansSerifFamily: 'Geist',
        fontFiles: ['Geist-Regular', 'Geist-SemiBold', 'LiberationSans-Regular', 'LiberationSans-Bold', 'DejaVuSans', 'NotoSansMath-Alphanumeric', 'NotoEmoji', 'DroidSansFallback']
          .map(f => fileURLToPath(new URL(`../fonts/${f}.ttf`, import.meta.url))),
      },
    }).render().asPng();
    return writeFileSync(out, png);
  }
  if (out) writeFileSync(out, svg); else process.stdout.write(svg);
}

function readLog(file: string): Commit[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, flags } = args(rest);
  const out = typeof flags.o === 'string' ? flags.o : undefined;
  const dir = directionOf(flags);
  switch (cmd) {
    case 'render': {
      const doc = load(pos[0] ?? die('render: missing input'));
      if (flags.mermaid) {
        if (doc.meta.type && CHART_TYPES.has(doc.meta.type)) process.stderr.write(`warning: type ${doc.meta.type} is exported as a flowchart; weights and positions are dropped\n`);
        const mm = toMermaid(doc); if (out) writeFileSync(out, mm); else process.stdout.write(mm); break;
      }
      if (out?.endsWith('.excalidraw')) die('render: the CLI outputs images (.png/.svg) or --mermaid; Excalidraw files come from the MCP server');
      const prev = typeof flags.prev === 'string' ? JSON.parse(readFileSync(flags.prev, 'utf8')) : undefined;
      const compare = typeof flags.compare === 'string' ? load(flags.compare) : undefined;
      const reading = !flags.plain;
      const anchor = prev ?? (compare && layout(compare, { direction: dir, reading }));
      await emit(layout(doc, { direction: dir, prev: anchor, compare, reading }), out, flags);
      break;
    }
    case 'fmt': {
      const file = pos[0] ?? die('fmt: missing input');
      const { doc, diagnostics } = gather(read(file));
      showDiags(file, diagnostics);
      const text = print(doc);
      if (flags.w && file !== '-') writeFileSync(file, text);
      else process.stdout.write(text);
      if (diagnostics.some(d => d.severity === 'error')) process.exitCode = 2;
      break;
    }
    case 'lint': {
      const file = pos[0] ?? die('lint: missing input');
      const { doc, diagnostics } = gather(read(file));
      if (diagnostics.some(d => d.severity === 'error')) {
        if (flags.json) console.log(JSON.stringify({ diagnostics }, null, 2));
        else showDiags(file, diagnostics);
        process.exitCode = 2;
        break;
      }
      const relayout = (d: Doc) => layout(d, { reading: !flags.plain });
      // One 12s clock for the drawing and the hint layouts. A hint that runs out of time is skipped.
      const { scene, q, advice, aspect } = withBudget(12_000, () => {
        const scene = layout(doc, { direction: dir, reading: !flags.plain });
        const q = quality(scene, membershipOf(doc));
        const advice = dir ? undefined : directionHint(doc, scene, relayout);
        const aspect = aspectFix(doc, scene, relayout);
        return { scene, q, advice, aspect };
      });
      const height = scene.height + headingHeight(scene);
      const notes = layoutNotes(q);
      if (flags.json) { process.stdout.write(JSON.stringify({ diagnostics, readingHints: readingHints(doc, scene), ...(notes.length ? { layoutNotes: notes } : {}), ...(advice ? { directionHint: advice } : {}), ...(aspect ? { aspectHint: aspect } : {}), quality: q, width: scene.width, height, layoutMs: scene.stats.ms }, null, 2) + '\n'); break; }
      for (const d of diagnostics) console.log(`${file}:${d.line}: ${d.severity}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
      for (const hint of readingHints(doc, scene)) console.log('reading: ' + hint);
      for (const note of notes) console.log('layout: ' + note);
      if (advice) console.log('layout: try ' + advice);
      if (aspect) console.log(aspect);
      console.log(`score ${q.score}/100  nodes ${q.nodes}  edges ${q.edges}  crossings ${q.crossings}  bends ${q.bends}  overlaps ${q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode + q.groupViolations}  ${scene.width}x${height}  ${scene.stats.ms}ms`);
      break;
    }
    case 'query': {
      const [file, first] = pos;
      if (file === '-') die('query: the diagram must be a file when questions come on stdin');
      let doc = load(file ?? die('query: missing input'));
      const ids = (v?: string) => v?.split(',').map(x => x.trim()).filter(Boolean);
      // One question as arguments, or with `-` several from stdin, one per line, answered in one run.
      // In a batch, patch lines (+, ~, -) change the diagram in memory for the questions after them: a what-if,
      // so "what breaks after these changes" needs no separate patch call. The file is not written.
      type Ask = { pos: string[]; flags: Record<string, string | true> } | { patch: string[] };
      const asks: Ask[] = [];
      if (first === '-') for (const l of read('-').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))) {
        const last = asks[asks.length - 1];
        // A question is impact, depends, path, between or cycles. A line that starts with +, ~ or -
        // is a patch, including `+x -> pg` with no space after the sign, which `scribex patch` accepts.
        if (/^[+~-]/.test(l)) last && 'patch' in last ? last.patch.push(l) : asks.push({ patch: [l] });
        else asks.push(args(splitQuoted(l)));
      } else asks.push({ pos: pos.slice(1), flags });
      if (!asks.length) die('query: no questions on stdin');
      const batch = first === '-';
      const change = (lines: string[]) => {
        const r = patchText(doc, lines.join('\n'), { force: true });
        // A warning (a new node on `+x -> pg`, for example) does not undo a patch that applied.
        // `scribex patch` prints that warning and still writes the diagram.
        if (!r.ok) return 'error: ' + (r.problems.join('; ') || 'patch not applied') + '\n(the diagram is unchanged for the questions after this)';
        doc = r.doc;
        const warn = r.problems.length ? '\n' + r.problems.join('\n') : '';
        return `applied ${lines.length} change${lines.length === 1 ? '' : 's'} in memory; the questions after this see them` + warn;
      };
      const one = ({ pos: [op, a, b], flags: f }: { pos: string[]; flags: Record<string, string | true> }) => {
        const two = op === 'path' || op === 'between';
        const fail = (m: string) => batch ? 'error: ' + m : die('query: ' + m);
        if (f.avoid === true) return fail('--avoid needs ids');
        if (f.depth === true) return fail('--depth needs a number');
        if (!op || (op !== 'cycles' && !a) || (two && !b)) return fail('expected impact|depends <ids>, path|between <from> <to>, or cycles' + (op ? ` (got: ${[op, a, b].filter(Boolean).join(' ')})` : ''));
        const flag = (k: string) => typeof f[k] === 'string' ? f[k] as string : undefined;
        try {
          return query(doc, { op: op as 'impact', nodes: two ? undefined : ids(a), from: two ? ids(a) : undefined,
            to: two ? ids(b) : undefined, avoid: ids(flag('avoid')), depth: flag('depth') === undefined ? undefined : Number(flag('depth')) });
        } catch (error) { return fail(error instanceof Error ? error.message : String(error)); }
      };
      if (!batch) process.stdout.write(one(asks[0] as Exclude<Ask, { patch: string[] }>));
      else process.stdout.write(asks.map((q, i) => {
        if ('patch' in q) return `## ${i + 1}. patch (${q.patch.length} line${q.patch.length === 1 ? '' : 's'})\n${change(q.patch)}`;
        const flagText = Object.entries(q.flags).map(([k, v]) => v === true ? `--${k}` : `--${k} ${v}`).join(' ');
        return `## ${i + 1}. ${[...q.pos, flagText].filter(Boolean).join(' ')}\n${one(q).trimEnd()}`;
      }).join('\n\n') + '\n');
      break;
    }
    case 'plan': {
      if (!pos.length) die('plan: pass the intent\'s diagrams, or a folder of .dgm files');
      const files = pos.flatMap(p => statSync(p, { throwIfNoEntry: false })?.isDirectory()
        ? readdirSync(p).filter(f => f.endsWith('.dgm')).sort().map(f => join(p, f)) : [p]);
      const items = files.map(f => {
        const { doc, diagnostics } = gather(read(f));
        showDiags(f, diagnostics);
        if (diagnostics.some(d => d.severity === 'error')) process.exit(2);
        return { doc, ref: f };
      });
      if (flags.done === true) die('--done needs a comma-separated list of task keys');
      const done = typeof flags.done === 'string' ? flags.done.split(',').map(s => s.trim()).filter(Boolean) : [];
      try {
        const plan = planIntent(items, done);
        process.stdout.write(planText(plan) + '\n');
        if (out?.endsWith('.dgm')) writeFileSync(out, planSource(plan));
        else if (out) await emit(layout(parse(planSource(plan)).doc, { direction: dir }), out, flags);
      } catch (e) {
        if (!(e instanceof PlanError)) throw e;
        process.stderr.write(`not safe to hand to parallel agents yet:\n${e.problems.map(p => '  ' + p).join('\n')}\n`);
        process.exitCode = 2;
      }
      break;
    }
    case 'outline': process.stdout.write(outline(load(pos[0] ?? die('outline: missing input')))); break;
    case 'diff': {
      if (pos.length < 2) die('diff: need two files');
      process.stdout.write(diffText(load(pos[0]), load(pos[1])));
      break;
    }
    case 'patch': {
      if (pos.length < 2) die('patch: need base and patch');
      const patch = read(pos[1]);
      const r = patchText(load(pos[0]), patch, { force: !!flags.force });
      for (const p of r.problems) process.stderr.write(`patch: ${p}\n`);
      if (r.conflict) die(`patch: base mismatch (patch made against ${r.conflict.expected}, file is ${r.conflict.actual}); use --force to apply anyway`);
      if (!r.ok) { process.exitCode = 2; break; }
      const text = print(r.doc);
      if (out) writeFileSync(out, text); else process.stdout.write(text);
      break;
    }
    case 'commit': {
      const [logFile, patchFile] = pos;
      if (!logFile || !patchFile) die('commit: need log and patch');
      const patch = read(patchFile);
      {
        const log = readLog(logFile);
        const clock = new HLC(typeof flags.actor === 'string' ? flags.actor : 'cli');
        if (log.length) clock.observe(log.reduce((m, c) => (c.key > m ? c.key : m), log[0].key));
        const doc = replay(log);
        const parsed = parseOps(patch, 'patch', doc);
        for (const d of parsed.diagnostics) process.stderr.write(`patch:${d.line}: ${d.message}\n`);
        if (parsed.diagnostics.some(d => d.severity === 'error')) { process.exitCode = 2; break; }
        if (parsed.base && parsed.base !== versionOf(doc) && !flags.force) throw Error(`commit: base mismatch (expected ${parsed.base}, log head is ${versionOf(doc)})`);
        const r = commit(doc, parsed.ops, clock, typeof flags.m === 'string' ? flags.m : undefined);
        appendFileSync(logFile, JSON.stringify(r.commit) + '\n');
        console.log(`${r.commit.key} ${r.commit.parent} -> ${r.commit.version} (${r.commit.ops.length} ops)`);
      }
      break;
    }
    case 'history': {
      for (const c of readLog(pos[0] ?? die('history: missing log')).sort((a, b) => (a.key < b.key ? -1 : 1))) {
        const { ms, actor } = HLC.parse(c.key);
        console.log(`${c.key}  ${new Date(ms).toISOString()}  ${actor.padEnd(10)} ${c.version}  ${c.ops.length} ops${c.msg ? '  ' + c.msg : ''}`);
      }
      break;
    }
    case 'replay': {
      const log = readLog(pos[0] ?? die('replay: missing log')).sort((a, b) => (a.key < b.key ? -1 : 1));
      if (typeof flags.frames === 'string') {
        mkdirSync(flags.frames, { recursive: true });
        let prev: Scene | undefined, i = 0;
        for (const { doc } of frames(log)) {
          const scene = layout(doc, { direction: dir, prev });
          writeFileSync(join(flags.frames, `${String(i++).padStart(4, '0')}.svg`), renderSvg(scene));
          prev = scene;
        }
        console.log(`wrote ${i} frames to ${flags.frames}`);
        break;
      }
      let until = typeof flags.at === 'string' ? flags.at : undefined;
      if (typeof flags.step === 'string') until = log[Math.min(log.length - 1, Number(flags.step))]?.key;
      const doc = log.length ? replay(log, { until }) : emptyDoc();
      if (out && !out.endsWith('.dgm')) await emit(layout(doc, { direction: dir }), out, flags);
      else if (out) writeFileSync(out, print(doc));
      else process.stdout.write(print(doc));
      break;
    }
    case undefined: case 'help': case '--help': case '-h': process.stdout.write(HELP); break;
    default: die(`unknown command '${cmd}'\n\n${HELP}`);
  }
}
main().catch(e => {
  if (e instanceof DiagramError) die(e.message);
  const err = e as NodeJS.ErrnoException;
  if (err?.code === 'ENOENT') die(`no such file: ${err.path ?? ''}`.trim());
  die(e instanceof Error ? e.message : String(e));
});
