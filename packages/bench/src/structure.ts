// Structure benchmark: do agents answer structural questions about a system better when they read it as prose,
// Mermaid or dgm source, or when they ask dgm's query tool? Three sizes of the same generated platform, five tiers
// of questions (direct dependencies, failure impact, routes that avoid a node, dependency loops, and impact after
// fifteen edits). Gold answers come from a plain graph walk over the generator's own edge list, independent of dgm.
//
//   pnpm bench:structure                 # offline: self-test the grader and dgm's answers, write docs/structure-bench.md
//   pnpm bench:structure --plan          # list the live requests and a cost estimate, call nothing
//   pnpm bench:structure --yes           # run the live arms (needs ANTHROPIC_API_KEY or `ant auth login`)
//   pnpm bench:structure --export dir    # one prompt per arm and size, for agents without API access (e.g. subagents)
//   pnpm bench:structure --grade dir     # grade dir/<arm>-<size>/answers.md and add the table to the report
//   pnpm bench:structure --grade "A=d1,d2;B=d3"  # several runs, grouped by model: summary across runs, then each run
//
// Flags: --model claude-opus-5-5  --effort low|medium|high  --arms prose,mermaid,dgm,tools  --sizes 12,60,300
//        --tiers direct,impact,route,loops,edits  --n 1  --concurrency 4  --show
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { parse, patchText, print, type Doc } from '@scribex/core';
import { getEncoding } from 'js-tiktoken';
import { queryDiagram, readDiagram } from '../../cloudflare/src/read.ts';
import { DSL_PRIMER, PATCH_PRIMER, TOOLS } from '../../cloudflare/src/tools.ts';

const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const MODEL = opt('model', 'claude-opus-5-5');
const EFFORT = opt('effort', 'medium') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type Arm = 'prose' | 'mermaid' | 'dgm' | 'tools';
const ARMS = opt('arms', 'prose,mermaid,dgm,tools').split(',') as Arm[];
const SIZES = opt('sizes', '12,60,300').split(',').map(Number);
type Tier = 'direct' | 'impact' | 'route' | 'loops' | 'edits';
const TIERS = opt('tiers', 'direct,impact,route,loops,edits').split(',') as Tier[];
const N = Number(opt('n', '1'));
const CONC = Number(opt('concurrency', '4'));
const PRICE: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5], 'claude-fable-5-2': [8, 40],
};
const enc = getEncoding('o200k_base');
const tok = (s: string) => enc.encode(s).length;

// ---------- the system ----------
interface Comp { id: string; label: string; role: string; group: string }
interface System { comps: Comp[]; edges: [string, string, string][] }
const DOMAINS = ['orders', 'payments', 'catalog', 'users', 'search', 'shipping', 'billing', 'notify', 'media', 'auth', 'pricing', 'reviews'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

/** A plausible platform: clients, a gateway, services that call earlier services, databases, event queues, a few
 * callbacks that create dependency loops, an auth service in front of customer data, and one back door to it. */
function generate(services: number, seed = 7): System {
  const rnd = rng(seed);
  const comps: Comp[] = [];
  const edges: [string, string, string][] = [];
  const add = (id: string, label: string, role: string, group = '') => comps.push({ id, label, role, group });
  add('web', 'Web app', 'external'); add('mobile', 'Mobile app', 'external'); add('admin', 'Admin console', 'external');
  add('gw', 'API gateway', 'api');
  edges.push(['web', 'gw', 'HTTPS'], ['mobile', 'gw', 'HTTPS']);
  const svc: string[] = [];
  for (let i = 0; i < services; i++) {
    const d = DOMAINS[i % DOMAINS.length], k = Math.floor(i / DOMAINS.length);
    const id = d + (k ? k + 1 : ''), name = cap(d) + (k ? ' ' + (k + 1) : '');
    add(id, name + ' service', 'service', d);
    svc.push(id);
    if (id === 'users') { add('pii', 'Customer PII DB', 'db', d); continue; }
    if (rnd() < 0.6) { add(id + '_db', name + ' DB', 'db', d); edges.push([id, id + '_db', 'reads and writes']); }
    if (rnd() < 0.3) { add(id + '_q', name + ' events', 'queue', d); edges.push([id, id + '_q', 'publishes']); }
  }
  // the gateway never routes straight to customer data: that goes through auth
  for (const id of svc.slice(0, 6)) if (id !== 'users') edges.push(['gw', id, 'routes']);
  for (const id of svc.slice(6)) if (rnd() < 0.25) edges.push(['gw', id, 'routes']);
  // customer data sits behind auth; support tooling has its own route to it
  if (svc.includes('users')) {
    edges.push(['gw', 'auth', 'verifies']);
    edges.push(['auth', 'users', 'loads profile'], ['users', 'pii', 'reads and writes']);
    add('support', 'Support tools service', 'service', 'users');
    edges.push(['admin', 'support', 'HTTPS'], ['support', 'users', 'looks up']);
  }
  const has = (a: string, b: string) => edges.some(e => e[0] === a && e[1] === b);
  for (let i = 1; i < svc.length; i++) for (let c = 0; c < 2; c++) if (rnd() < 0.7) {
    const t = svc[Math.floor(rnd() * i)];
    if (t !== 'users' && !has(svc[i], t)) edges.push([svc[i], t, 'calls']);
  }
  for (const q of comps.filter(c => c.role === 'queue')) for (let c = 0; c < 2; c++) {
    const s = svc[Math.floor(rnd() * svc.length)];
    if (!q.id.startsWith(s + '_') && !has(s, q.id)) edges.push([s, q.id, 'consumes']);
  }
  // callbacks into a service that already depends on the caller close a few loops
  const down = (from: string) => {
    const seen = new Set([from]);
    for (let f = [from]; f.length;) f = f.flatMap(x => edges.filter(e => e[0] === x && !seen.has(e[1])).map(e => (seen.add(e[1]), e[1])));
    return seen;
  };
  for (let i = 0, tries = 0; i < Math.max(1, Math.round(services / 25)) && tries < 200; tries++) {
    const a = svc[1 + Math.floor(rnd() * (svc.length - 1))];
    const later = svc.filter(b => b !== a && b !== 'users' && a !== 'users' && !has(a, b) && down(b).has(a));
    if (!later.length) continue;
    edges.push([a, later[Math.floor(rnd() * later.length)], 'callback']);
    i++;
  }
  return { comps, edges };
}

// ---------- encodings ----------
function toDgm(sys: System): string {
  const lines = ['title: Platform'];
  for (const c of sys.comps.filter(c => !c.group)) lines.push(`${c.id}: ${c.label} [${c.role}]`);
  for (const g of DOMAINS) {
    const inside = sys.comps.filter(c => c.group === g);
    if (!inside.length) continue;
    lines.push(`group ${g}_domain: ${cap(g)} {`, ...inside.map(c => `  ${c.id}: ${c.label} [${c.role}]`), '}');
  }
  for (const [a, b, l] of sys.edges) lines.push(`${a} -> ${b}: ${l}`);
  const r = parse(lines.join('\n'));
  const errors = r.diagnostics.filter(d => d.severity === 'error');
  if (errors.length) throw Error('generated dgm is invalid: ' + JSON.stringify(errors.slice(0, 3)));
  return print(r.doc);
}
const VERB: Record<string, string> = {
  HTTPS: 'connects over HTTPS to', routes: 'routes requests to', verifies: 'verifies tokens with', 'loads profile': 'loads profiles from',
  'looks up': 'looks up customers in', calls: 'calls', callback: 'calls back into', publishes: 'publishes events to',
  consumes: 'consumes events from', 'reads and writes': 'reads from and writes to',
};
function toProse(sys: System): string {
  const label = new Map(sys.comps.map(c => [c.id, c.label]));
  return sys.comps.map(c => {
    const out = sys.edges.filter(e => e[0] === c.id).map(e => `${VERB[e[2]]} the ${label.get(e[1])}`);
    const kind = { external: 'a client', api: 'an API', service: 'a service', db: 'a database', queue: 'an event queue' }[c.role];
    return `The ${c.label} is ${kind}${c.group ? ` in the ${c.group} domain` : ''}.` + (out.length ? ` It ${out.join(', ')}.` : '');
  }).join('\n') + '\n';
}
function toMermaid(sys: System): string {
  const lines = ['flowchart LR'];
  for (const c of sys.comps.filter(c => !c.group)) lines.push(`  ${c.id}["${c.label}"]`);
  for (const g of DOMAINS) {
    const inside = sys.comps.filter(c => c.group === g);
    if (inside.length) lines.push(`  subgraph ${g}_group["${cap(g)}"]`, ...inside.map(c => `    ${c.id}["${c.label}"]`), '  end');
  }
  for (const [a, b, l] of sys.edges) lines.push(`  ${a} -->|${l}| ${b}`);
  return lines.join('\n') + '\n';
}

// ---------- gold answers: a plain walk over the edge list ----------
function reach(sys: System, start: string, dir: 'up' | 'down', avoid = new Set<string>()) {
  const seen = new Set([start]);
  for (let frontier = [start]; frontier.length;) {
    const next: string[] = [];
    for (const [a, b] of sys.edges) {
      const [here, there] = dir === 'down' ? [a, b] : [b, a];
      if (frontier.includes(here) && !seen.has(there) && !avoid.has(there)) { seen.add(there); next.push(there); }
    }
    frontier = next;
  }
  seen.delete(start);
  return seen;
}
function loopMembers(sys: System) {
  const ids = sys.comps.map(c => c.id);
  return ids.filter(id => reach(sys, id, 'down').has(id) || [...reach(sys, id, 'down')].some(o => reach(sys, o, 'down').has(id))).sort();
}

// ---------- edits, applied to the generator's structure and described in words ----------
interface EditStep { text: string; apply: (s: System) => void }
function edits(sys: System, count: number, seed: number): EditStep[] {
  const rnd = rng(seed);
  const name = (s: System, id: string) => `${s.comps.find(c => c.id === id)!.label} (${id})`;
  const steps: EditStep[] = [];
  const work: System = { comps: [...sys.comps], edges: [...sys.edges] };
  const services = () => work.comps.filter(c => c.role === 'service').map(c => c.id);
  for (let i = 0; i < count; i++) {
    const kind = i % 4, svc = services();
    const pick = () => svc[Math.floor(rnd() * svc.length)];
    let step: EditStep;
    if (kind === 0) {
      const [a, b] = [pick(), pick()];
      if (a === b || work.edges.some(e => e[0] === a && e[1] === b)) { i--; continue; }
      step = { text: `${name(work, a)} now also calls ${name(work, b)}.`, apply: s => { s.edges.push([a, b, 'calls']); } };
    } else if (kind === 1) {
      const calls = work.edges.filter(e => e[2] === 'calls');
      const [a, b] = calls[Math.floor(rnd() * calls.length)];
      step = { text: `${name(work, a)} no longer calls ${name(work, b)}.`, apply: s => { s.edges = s.edges.filter(e => !(e[0] === a && e[1] === b)); } };
    } else if (kind === 2) {
      const host = pick(), id = 'new' + (i + 1), group = work.comps.find(c => c.id === host)!.group;
      const dep = pick();
      step = {
        text: `Add a new service, Feature ${i + 1} service (${id}), in the ${group} domain, with its own database, Feature ${i + 1} DB (${id}_db). ${name(work, host)} calls it, and it calls ${name(work, dep)} and reads from and writes to its database.`,
        apply: s => {
          s.comps.push({ id, label: `Feature ${i + 1} service`, role: 'service', group }, { id: id + '_db', label: `Feature ${i + 1} DB`, role: 'db', group });
          s.edges.push([host, id, 'calls'], [id, dep, 'calls'], [id, id + '_db', 'reads and writes']);
        },
      };
    } else {
      const candidates = svc.filter(id => !['users', 'auth', 'support'].includes(id));
      const gone = candidates[Math.floor(rnd() * candidates.length)];
      step = { text: `Retire ${name(work, gone)}: remove it and every connection to or from it.`, apply: s => {
        s.comps = s.comps.filter(c => c.id !== gone); s.edges = s.edges.filter(e => e[0] !== gone && e[1] !== gone);
      } };
    }
    step.apply(work);
    steps.push(step);
  }
  return steps;
}

// ---------- questions ----------
interface Question { id: string; size: number; tier: Tier; text: string; gold: string[]; kind: 'set' | 'route'; route?: { from: string; to: string; avoid: string }; edits?: EditStep[]; oracle: string }
const SEMANTICS = 'A connection from X to Y (an arrow X -> Y, or a sentence saying X calls, uses, reads, publishes to or consumes from Y) means X depends on Y. If Y goes down, X is affected, and so is everything that depends on X, all the way up.';

function questions(size: number, sys: System, doc: Doc): Question[] {
  const label = (id: string) => `${sys.comps.find(c => c.id === id)!.label} (${id})`;
  const out: Question[] = [];
  const q = (x: Omit<Question, 'size'>) => out.push({ ...x, size });
  const services = sys.comps.filter(c => c.role === 'service').map(c => c.id);
  const ranked = (ids: string[]) => ids.map(id => [id, reach(sys, id, 'up').size] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const ask = (a: Record<string, unknown>) => queryDiagram(doc, a);
  const at = (n: number, xs: readonly (readonly [string, number])[]) => xs[Math.min(n, xs.length - 1)][0];
  // direct: the three services with the most direct dependencies
  const fan = services.map(id => [id, sys.edges.filter(e => e[0] === id).length] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const [i, [id]] of fan.slice(0, 2).entries())
    q({ id: `${size}-direct-${i + 1}`, tier: 'direct', kind: 'set', text: `Which components does ${label(id)} depend on directly (one hop only)?`,
      gold: [...reach(sys, id, 'down')].filter(x => sys.edges.some(e => e[0] === id && e[1] === x)).sort(), oracle: ask({ op: 'depends', nodes: [id], depth: 1 }) });
  // impact: the most depended-on database and a mid-ranked service
  const dbs = ranked(sys.comps.filter(c => c.role === 'db').map(c => c.id)), svcs = ranked(services);
  for (const [i, id] of [at(0, dbs), at(Math.floor(svcs.length / 3), svcs)].entries())
    q({ id: `${size}-impact-${i + 1}`, tier: 'impact', kind: 'set', text: `If ${label(id)} goes down, which components are affected? List every component that depends on it directly or through other components. Do not list ${id} itself.`,
      gold: [...reach(sys, id, 'up')].sort(), oracle: ask({ op: 'impact', nodes: [id] }) });
  // routes: the public clients cannot reach customer data without auth; the admin console can
  if (services.includes('users')) for (const [i, from] of ['web', 'admin'].entries()) {
    const ok = reach(sys, from, 'down', new Set(['auth'])).has('pii');
    q({ id: `${size}-route-${i + 1}`, tier: 'route', kind: 'route', route: { from, to: 'pii', avoid: 'auth' },
      text: `Is there a route from ${label(from)} to ${label('pii')} that never passes through ${label('auth')}? If there is, give one such route as the ordered list of component ids from ${from} to pii, one per line. If there is none, answer only: none.`,
      gold: ok ? ['exists'] : ['none'], oracle: ask({ op: 'path', from: [from], to: ['pii'], avoid: ['auth'] }) });
  }
  q({ id: `${size}-loops-1`, tier: 'loops', kind: 'set', text: 'Which components are part of a dependency loop, meaning they depend on themselves through other components? List every such component, or answer only: none.',
    gold: loopMembers(sys), oracle: ask({ op: 'cycles' }) });
  // edits: fifteen changes, then an impact question on the result
  const steps = edits(sys, 15, size * 31);
  const after: System = { comps: [...sys.comps], edges: [...sys.edges] };
  for (const s of steps) s.apply(after);
  const target = ranked(after.comps.filter(c => c.role === 'db').map(c => c.id)).map(([id]) => [id, reach(after, id, 'up').size] as const)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  q({ id: `${size}-edits-1`, tier: 'edits', kind: 'set', edits: steps,
    text: `The system has changed. Apply these ${steps.length} changes in order:\n${steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n')}\n\nAfter all of the changes, if ${after.comps.find(c => c.id === target)!.label} (${target}) goes down, which components are affected? List every component that depends on it directly or through other components. Do not list ${target} itself.`,
    gold: [...reach(after, target, 'up')].sort(), oracle: '' });
  return out.filter(x => TIERS.includes(x.tier));
}

// ---------- grading ----------
interface Grade { precision: number; recall: number; exact: boolean; note?: string }
function answerLines(text: string) {
  const blocks = [...text.matchAll(/```(?:answer)?\s*\n([\s\S]*?)```/g)];
  const body = blocks.length ? blocks[blocks.length - 1][1] : text.trim().split('\n').slice(-1)[0];
  return body.split(/\n|,|->|→/).map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/[`.;]+$/g, '').trim()).filter(Boolean);
}
function resolver(sys: System) {
  const byName = new Map<string, string>();
  // Prose never shows ids, so a reader may write a name as an id: "Notify events" as notify_events.
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  for (const c of sys.comps) for (const label of [c.label, c.label.replace(/ (\d+)/g, '$1')]) for (const name of [slug(label), slug(label.replace(/ service$/, ''))]) if (!byName.has(name)) byName.set(name, c.id);
  for (const c of sys.comps) { byName.set(c.id.toLowerCase(), c.id); byName.set(c.label.toLowerCase(), c.id); byName.set(`${c.label} (${c.id})`.toLowerCase(), c.id); }
  // Last resort: a shortened name ("gateway" for "API gateway") counts only if exactly one component's name contains it as whole words.
  const partial = (s: string) => {
    const want = '_' + slug(s) + '_';
    if (want.length < 4) return undefined;
    const hits = sys.comps.filter(c => ('_' + slug(c.label) + '_').includes(want));
    return hits.length === 1 ? hits[0].id : undefined;
  };
  return (s: string) => byName.get(s.toLowerCase().replace(/^the\s+/, '')) ?? byName.get(s.toLowerCase().replace(/\s*\((.+)\)$/, '').replace(/^the\s+/, '')) ?? partial(s) ?? '?' + s;
}
function grade(q: Question, sys: System, answer: string): Grade {
  const after: System = { comps: [...sys.comps], edges: [...sys.edges] };
  for (const s of q.edits ?? []) s.apply(after);
  const name = resolver(after);
  const got = answerLines(answer).map(name);
  if (q.kind === 'route') {
    const none = got.length === 1 && got[0] === '?none';
    if (q.gold[0] === 'none') return { precision: +none, recall: +none, exact: none };
    if (none) return { precision: 0, recall: 0, exact: false, note: 'said none' };
    const { from, to, avoid } = q.route!;
    const valid = got[0] === from && got.at(-1) === to && !got.includes(avoid) &&
      got.every((id, i) => i === 0 || after.edges.some(e => e[0] === got[i - 1] && e[1] === id));
    return { precision: +valid, recall: +valid, exact: valid, note: valid ? undefined : 'invalid route: ' + got.join(' > ') };
  }
  if (got.length === 1 && got[0] === '?none') got.length = 0;
  const gold = new Set(q.gold), mine = new Set(got);
  const hit = [...mine].filter(x => gold.has(x)).length;
  return { precision: mine.size ? hit / mine.size : +!gold.size, recall: gold.size ? hit / gold.size : +!mine.size, exact: hit === gold.size && mine.size === gold.size };
}

// ---------- prompts ----------
const ANSWER = 'End your reply with the answer in a fenced block that starts with ```answer, one component per line (its id, or its name exactly as written), or the single word none. Nothing else in that block.';
function system(arm: Arm, sys: System, dgm: string) {
  const intro = 'You answer questions about the architecture of a software platform. ' + SEMANTICS + ' ' + ANSWER;
  if (arm === 'tools') return `${intro}\n\nThe platform is stored as the diagram with id "platform". You cannot see it directly; use the tools. Diagram syntax for patches:\n${DSL_PRIMER}\n${PATCH_PRIMER}`;
  const body = arm === 'prose' ? toProse(sys) : arm === 'mermaid' ? '```mermaid\n' + toMermaid(sys) + '```' : '```dgm\n' + dgm + '```';
  return `${intro}\n\nThe platform${arm === 'prose' ? ', described component by component' : arm === 'mermaid' ? ' as a Mermaid flowchart' : ' as dgm diagram source (`a -> b: label` is a connection, `[role]` is a component role, `group` blocks are domains)'}:\n\n${body}`;
}
const TOOL_NAMES = ['diagram_read', 'diagram_patch', 'diagram_query'];
const tools = TOOLS.filter(t => TOOL_NAMES.includes(t.name)).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema as unknown as Anthropic.Beta.BetaTool.InputSchema, eager_input_streaming: true }));

/** The tool arm runs against a local copy of the stored diagram, using the same functions as the MCP server. */
function toolHost(source: string) {
  let doc = parse(source).doc;
  return (name: string, input: Record<string, unknown>): { text: string; error?: boolean } => {
    if (typeof input !== 'object' || input === null) return { text: 'Invalid input: expected an object', error: true };
    if (input.id !== 'platform') return { text: `no diagram '${String(input.id)}'`, error: true };
    try {
      if (name === 'diagram_query') return { text: queryDiagram(doc, input) };
      if (name === 'diagram_read') {
        if (input.around !== undefined && !Array.isArray(input.around)) return { text: 'around must be a list of ids', error: true };
        const r = readDiagram(doc, String(input.view ?? 'outline'), input.around as string[] | undefined, input.depth === undefined ? undefined : Number(input.depth));
        return { text: 'version: ' + ('version' in r ? r.version : '') + '\n' + ('source' in r ? r.source : 'outline' in r ? r.outline : JSON.stringify(r)) };
      }
      if (name === 'diagram_patch') {
        if (typeof input.patch !== 'string') return { text: 'patch must be a string', error: true };
        const r = patchText(doc, input.patch);
        if (!r.ok) return { text: 'patch rejected: ' + JSON.stringify(r.problems ?? r), error: true };
        doc = r.doc;
        return { text: `version: ${r.version}\napplied ${r.ops.length} change${r.ops.length === 1 ? '' : 's'}` };
      }
    } catch (error) { return { text: String(error instanceof Error ? error.message : error), error: true }; }
    return { text: 'unknown tool ' + name, error: true };
  };
}

// ---------- offline report ----------
function offline() {
  const rows: string[] = [], checks: string[] = [];
  let failures = 0;
  const fail = (m: string) => { failures++; checks.push('FAIL ' + m); };
  for (const size of SIZES) {
    const sys = generate(size), dgm = toDgm(sys), doc = parse(dgm).doc;
    // the encodings carry the same facts
    if (doc.nodes.size !== sys.comps.length || doc.edges.size !== sys.edges.length) fail(`${size}: dgm has ${doc.nodes.size}/${doc.edges.size}, expected ${sys.comps.length}/${sys.edges.length}`);
    if (toMermaid(sys).split('\n').filter(l => l.includes('-->')).length !== sys.edges.length) fail(`${size}: mermaid edge count`);
    if (toProse(sys).split(/, |It /).length - 1 < sys.edges.length) fail(`${size}: prose edge count`);
    const lens = { prose: tok(toProse(sys)), mermaid: tok(toMermaid(sys)), dgm: tok(dgm) };
    for (const q of questions(size, sys, doc)) {
      // the engine's own answer must be the gold answer
      let oracle = q.oracle;
      if (q.tier === 'edits') {
        const host = toolHost(dgm);
        const patch = editPatch(q.edits!, sys);
        const r = host('diagram_patch', { id: 'platform', patch });
        if (r.error) fail(`${q.id}: scripted patch failed: ${r.text}`);
        const target = q.text.match(/if .+ \((\w+)\) goes down/)![1];
        oracle = r.text + '\n' + host('diagram_query', { id: 'platform', op: 'impact', nodes: [target] }).text;
      }
      const oracleAnswer = q.tier === 'loops' ? oracle.split('\n').slice(2).flatMap(l => l.replace(/^\d+: /, '').split(', ')).filter(Boolean)
        : q.tier === 'route' ? (/: none$/m.test(oracle) ? ['none'] : [q.route!.from, ...oracle.split('\n').slice(2).map(l => l.split(' -> ')[1]?.split(':')[0]).filter(Boolean)])
        : oracle.split('\n').filter(l => /^\d+: /.test(l)).flatMap(l => l.replace(/^\d+: /, '').split(', '));
      const g = grade(q, sys, '```answer\n' + oracleAnswer.join('\n') + '\n```');
      if (!g.exact) fail(`${q.id}: dgm query answer is not the gold answer (${g.note ?? `${oracleAnswer.length} vs ${q.gold.length}`})`);
      // negative controls: an empty answer, and for impact questions the one-hop answer, must not grade exact
      if (q.kind === 'set' && q.gold.length && grade(q, sys, '```answer\nnone\n```').exact) fail(`${q.id}: empty answer graded exact`);
      if (q.tier === 'impact' || q.tier === 'edits') {
        const after: System = { comps: [...sys.comps], edges: [...sys.edges] };
        for (const s of q.edits ?? []) s.apply(after);
        const target = q.text.match(/\((\w+)\) goes down/)![1];
        const shallow = after.edges.filter(e => e[1] === target).map(e => e[0]);
        if (shallow.length !== q.gold.length && grade(q, sys, '```answer\n' + shallow.join('\n') + '\n```').exact) fail(`${q.id}: one-hop answer graded exact`);
      }
      if (q.kind === 'route' && q.gold[0] === 'exists' && grade(q, sys, '```answer\n' + q.route!.from + '\n' + q.route!.to + '\n```').exact) fail(`${q.id}: invented shortcut graded exact`);
      const answerTok = tok('```answer\n' + oracleAnswer.join('\n') + '\n```');
      const toolTok = q.tier === 'edits' ? tok(editPatch(q.edits!, sys)) + tok(oracle) + 60 : tok(oracle) + 30;
      const hops = Math.max(0, ...oracle.split('\n').filter(l => /^\d+: /.test(l)).map(l => +l.split(':')[0]));
      rows.push(`| ${size} | ${sys.comps.length} / ${sys.edges.length} | ${q.tier} | ${q.kind === 'route' ? q.gold[0] : q.gold.length} | ${q.tier === 'impact' || q.tier === 'edits' ? hops : ''} | ${lens.prose} | ${lens.mermaid} | ${lens.dgm} | ${toolTok} | ${answerTok} |`);
    }
  }
  const md = `# Structure benchmark

Can an agent answer structural questions about a system (what does X use, what breaks if X fails, is there a route
that skips auth, where are the loops, what breaks after fifteen changes) more accurately and cheaply when it reads the
system as prose, as Mermaid or as dgm source, or when it asks dgm's \`diagram_query\` tool?

The same generated platform is built at three sizes. Gold answers come from a plain graph walk over the generator's
edge list, independent of dgm. Run \`pnpm bench:structure\` to regenerate this page offline, \`--plan\` for the live
request list and cost, and \`--yes\` to run the live arms.

## Offline: what each arm has to read

Tokens are o200k_base, a stand-in for Claude's tokenizer. The prose, Mermaid and dgm arms read the whole system for
every question. The tool column is what an agent reads and writes when it calls \`diagram_query\` once (plus one
\`diagram_patch\` for the edits tier); it does not include the tool definitions or the agent's reasoning. Hops is how
far the deepest affected component sits from the failure, which is how many steps a reader has to trace.

| Services | Nodes / edges | Tier | Gold | Hops | Prose | Mermaid | dgm source | dgm tool | Answer |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
${rows.join('\n')}

## Self-test

${checks.length ? checks.join('\n\n') : `All ${rows.length} questions passed: dgm's query answer equals the independent gold answer on every question,
including impact after fifteen scripted patches; empty answers, one-hop answers to impact questions and invented
shortcuts on routes never grade exact; and the dgm, Mermaid and prose encodings carry every component and connection.`}

## Live results

Not run yet. \`pnpm bench:structure --yes\` asks ${MODEL} every question in every arm and appends accuracy, tokens and
time here. The prediction to test: the arms tie on direct questions, and the read-only arms lose accuracy on impact,
loops and edits as the system grows, while the tool arm stays exact at a fraction of the tokens.
`;
  const out = fileURLToPath(new URL('../../../docs/structure-bench.md', import.meta.url));
  // keep recorded live results; only the offline part is regenerated
  const kept = existsSync(out) ? readFileSync(out, 'utf8').split(/^## Live results/m)[1] : undefined;
  if (!flag('no-write')) writeFileSync(out, kept && !kept.includes('Not run yet') ? md.split(/^## Live results/m)[0] + '## Live results' + kept : md);
  console.log(md.split('## Self-test')[0].split('## Offline')[1].split('\n').slice(-SIZES.length * 8 - 2).join('\n'));
  console.log(checks.length ? checks.join('\n') : `self-test: ${rows.length}/${rows.length} questions, dgm answers match gold, controls caught`);
  if (failures) process.exit(1);
}

/** The edits as one dgm patch, written the way an agent would: one line per change. */
function editPatch(steps: EditStep[], sys: System): string {
  const work: System = { comps: [...sys.comps], edges: [...sys.edges] };
  for (const s of steps) s.apply(work);
  // An agent writes these lines itself from the change list; here they are built from the two structures.
  const lines: string[] = [];
  const key = (e: [string, string, string]) => e.join('\u0000');
  const old = new Set(sys.edges.map(key)), now = new Set(work.edges.map(key));
  const kept = new Set(work.comps.map(c => c.id));
  for (const c of sys.comps) if (!kept.has(c.id)) lines.push(`- ${c.id}`);
  for (const c of work.comps) if (!sys.comps.some(o => o.id === c.id)) lines.push(`+ ${c.id}: ${c.label} [${c.role}]`);
  for (const e of sys.edges) if (!now.has(key(e)) && kept.has(e[0]) && kept.has(e[1])) lines.push(`- ${e[0]} -> ${e[1]}`);
  for (const e of work.edges) if (!old.has(key(e))) lines.push(`+ ${e[0]} -> ${e[1]}: ${e[2]}`);
  return lines.join('\n') + '\n';
}

// ---------- live ----------
interface Job { id: string; arm: Arm; q: Question; sys: System; system: string; user: string; dgm: string }
interface Result { id: string; arm: Arm; size: number; tier: Tier; rep: number; precision: number; recall: number; exact: boolean; note?: string; inputTokens: number; outputTokens: number; toolCalls: number; ms: number; cost: number; error?: string }

function jobs(): Job[] {
  const all: Job[] = [];
  for (const size of SIZES) {
    const sys = generate(size), dgm = toDgm(sys), doc = parse(dgm).doc;
    for (const q of questions(size, sys, doc)) for (const arm of ARMS)
      all.push({ id: `${q.id}-${arm}`, arm, q, sys, dgm, system: system(arm, sys, dgm), user: q.text });
  }
  return all;
}

async function live() {
  const all = jobs();
  if (flag('show')) { for (const j of all.slice(0, 8)) console.log(`=== ${j.id}\n--- system (${tok(j.system)} tokens)\n${j.system.slice(0, 1500)}\n--- user\n${j.user}\n`); return; }
  const [pin, pout] = PRICE[MODEL] ?? [4, 20];
  // system prompts are cached per arm and size; tool arm budgets ~4 round trips
  const estIn = all.reduce((s, j) => s + (j.arm === 'tools' ? 4 * (tok(j.system) + tok(j.user) + 1500) : tok(j.system) + tok(j.user)), 0) * N;
  const estOut = all.length * N * 2500;
  console.log(`${all.length * N} questions (${ARMS.join(', ')} × sizes ${SIZES.join(', ')}) on ${MODEL}, effort ${EFFORT}: ~${(estIn / 1e3).toFixed(0)}k input, ~${(estOut / 1e3).toFixed(0)}k output tokens, at most about $${((estIn * pin + estOut * pout) / 1e6).toFixed(2)} before caching`);
  if (!flag('yes')) { console.log('Plan only. Add --yes to call the API.'); return; }

  const client = new Anthropic({ maxRetries: 4 });
  const results: Result[] = [];
  const queue = all.flatMap(j => Array.from({ length: N }, (_, rep) => ({ j, rep })));
  let done = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { j, rep } = item;
      const t0 = performance.now();
      let inputTokens = 0, outputTokens = 0, cost = 0, toolCalls = 0;
      try {
        const host = j.arm === 'tools' ? toolHost(j.dgm) : undefined;
        const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: j.user }];
        let answer = '';
        for (let turn = 0; turn < 25; turn++) {
          const msg = await client.beta.messages.stream({
            model: MODEL, max_tokens: 32000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
            output_config: { effort: EFFORT },
            system: [{ type: 'text', text: j.system, cache_control: { type: 'ephemeral' } }],
            ...(host ? { tools } : {}),
            messages,
          }).finalMessage();
          const u = msg.usage;
          inputTokens += u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
          outputTokens += u.output_tokens;
          cost += (u.input_tokens * pin + (u.cache_read_input_tokens ?? 0) * pin * 0.1 + (u.cache_creation_input_tokens ?? 0) * pin * 1.25 + u.output_tokens * pout) / 1e6;
          if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') throw Error('stop_reason ' + msg.stop_reason);
          messages.push({ role: 'assistant', content: msg.content });
          const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
          if (!host || msg.stop_reason !== 'tool_use' || !uses.length) { answer = msg.content.flatMap(b => b.type === 'text' ? [b.text] : []).join(''); break; }
          toolCalls += uses.length;
          messages.push({ role: 'user', content: uses.map(b => {
            const r = host(b.name, b.input as Record<string, unknown>);
            return { type: 'tool_result' as const, tool_use_id: b.id, content: r.text, ...(r.error ? { is_error: true } : {}) };
          }) });
        }
        const g = grade(j.q, j.sys, answer);
        results.push({ id: j.id, arm: j.arm, size: j.q.size, tier: j.q.tier, rep, ...g, inputTokens, outputTokens, toolCalls, ms: performance.now() - t0, cost });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) { console.error('No credentials: run `ant auth login` or set ANTHROPIC_API_KEY.'); process.exit(1); }
        results.push({ id: j.id, arm: j.arm, size: j.q.size, tier: j.q.tier, rep, precision: 0, recall: 0, exact: false, inputTokens, outputTokens, toolCalls, ms: performance.now() - t0, cost, error: e instanceof Anthropic.APIError ? `API ${e.status}: ${e.message}` : String(e) });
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
  writeFileSync(`${outDir}structure-${MODEL}-${EFFORT}.json`, JSON.stringify(results, null, 1));
  const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  const rows: string[] = [];
  for (const size of SIZES) for (const tier of TIERS) for (const arm of ARMS) {
    const rs = results.filter(r => r.size === size && r.tier === tier && r.arm === arm);
    if (!rs.length) continue;
    rows.push(`| ${size} | ${tier} | ${arm} | ${rs.length} | ${(100 * mean(rs.map(r => +r.exact))).toFixed(0)}% | ${(100 * mean(rs.map(r => r.recall))).toFixed(0)}% | ${(100 * mean(rs.map(r => r.precision))).toFixed(0)}% | ${mean(rs.map(r => r.inputTokens)).toFixed(0)} | ${mean(rs.map(r => r.outputTokens)).toFixed(0)} | ${(mean(rs.map(r => r.ms)) / 1000).toFixed(1)} s | $${rs.reduce((s, r) => s + r.cost, 0).toFixed(3)} |`);
  }
  const md = `| Services | Tier | Arm | Runs | Exact | Recall | Precision | Input tokens | Output tokens | Time | Cost |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
${rows.join('\n')}

${results.filter(r => r.error).map(r => `- \`${r.id}\`: ${r.error}`).join('\n')}`;
  const file = `${outDir}structure-${MODEL}-${EFFORT}.md`;
  writeFileSync(file, `# Structure benchmark, live: ${MODEL}, effort ${EFFORT}\n\n${md}\n`);
  console.log(md);
  console.log(`\nwrote ${file}`);
}

// ---------- agents without API access: one session per arm and size answers every question in order ----------
const SESSION_RULES: Record<Arm, string> = {
  prose: 'Use the Read tool once, on this file only. Do not run commands, search files or write code: answer from what you read.',
  mermaid: 'Use the Read tool once, on this file only. Do not run commands, search files or write code: answer from what you read.',
  dgm: 'Use the Read tool once, on this file only. Do not run commands, search files or write code: answer from what you read.',
  tools: 'You cannot see the platform directly. The only commands you may run, from REPO, are these scribex CLI calls on FILE (no other commands, scripts or code):\n' +
    '  $CLI outline FILE                                   # every id with its label, group and degree\n' +
    '  $CLI query FILE impact|depends <ids> [--avoid ids] [--depth n]\n' +
    '  $CLI query FILE path|between <from ids> <to ids> [--avoid ids]\n' +
    '  $CLI query FILE cycles\n' +
    '  $CLI query FILE - <<\'Q\'  ...one question per line, as above without "$CLI query FILE"...  Q   # several questions in one call\n' +
    '  $CLI patch FILE - -o FILE <<\'PATCH\'  ...patch lines...  PATCH     # apply a change, in the patch syntax below\n' +
    'Ids are comma separated with no spaces. impact = everything that depends on the ids; depends = everything they rely on. ' +
    'In a batched query, patch lines (+ ..., ~ ..., - ...) between questions change the system in memory for the questions after them. ' +
    'Each command is a round trip, so answer everything in one command: the questions give each component\'s id, so skip the outline, and put every question, then the changes, then the question about the changed system in one batched query.',
};

/** The tool sessions run the built CLI, as `npx scribex` does, not the TypeScript source through tsx (about 0.4 s more per call). */
const CLI = fileURLToPath(new URL('../../../dist-npm/scribex/dist/cli.js', import.meta.url));

function exportSessions(dir: string) {
  const repo = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\/$/, '');
  if (ARMS.includes('tools') && !existsSync(CLI)) throw Error('Build the CLI first: pnpm build:npm');
  const manifest: { session: string; arm: Arm; size: number; prompt: string; questions: string[] }[] = [];
  for (const size of SIZES) {
    const sys = generate(size), dgm = toDgm(sys), doc = parse(dgm).doc, qs = questions(size, sys, doc);
    for (const arm of ARMS) {
      const session = `${arm}-${size}`, here = `${dir}/${session}`;
      mkdirSync(here, { recursive: true });
      const file = `${here}/platform.dgm`;
      if (arm === 'tools') writeFileSync(file, dgm);
      const rules = SESSION_RULES[arm].replaceAll('REPO', repo).replaceAll('FILE', file).replaceAll('$CLI', 'node ' + CLI);
      const body = arm === 'tools' ? `${'You answer questions about the architecture of a software platform. ' + SEMANTICS}\n\nPatch syntax:\n${PATCH_PRIMER}`
        : system(arm, sys, dgm).replace(' ' + ANSWER, '');
      const prompt = `${body}\n\n## Questions\n\nAnswer each question in order. Question ${qs.length} changes the system; the earlier questions are about the system as given.\n\n` +
        qs.map((q, i) => `### Q${i + 1}\n\n${q.text}`).join('\n\n') +
        `\n\n## How to answer\n\nWrite all of your answers to ${here}/answers.md with the Write tool, in this exact form, and nothing else in the file:\n\n## Q1\n\`\`\`answer\nid\nid\n\`\`\`\n\n## Q2\n...\n\nOne component per line inside each block (its id, or its name exactly as written), or the single word none. For a route, list the ids in order from start to end.\n`;
      writeFileSync(`${here}/prompt.md`, prompt);
      manifest.push({ session, arm, size, prompt: `${here}/prompt.md`, questions: qs.map(q => q.id) });
      console.log(`${session}: ${tok(prompt)} tokens, rules: ${rules.split('\n')[0].slice(0, 60)}`);
      writeFileSync(`${here}/rules.txt`, rules + '\n');
    }
  }
  writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 1));
}

/** Whole percent, except that anything short of 100 keeps one decimal so a near miss never reads as 100%. */
const pct = (x: number) => (x >= 1 ? '100' : x > 0.995 ? (Math.floor(1000 * x) / 10).toFixed(1) : (100 * x).toFixed(0)) + '%';

type Session = { size: number; arm: Arm; exact: number; n: number; recall: number; precision: number; tokens?: number; tools?: number; seconds?: number };

/** Grade one run directory: dir/<arm>-<size>/answers.md plus dir/usage.json. */
function gradeRun(dir: string) {
  const usage: Record<string, { tokens?: number; seconds?: number; tools?: number }> = existsSync(`${dir}/usage.json`) ? JSON.parse(readFileSync(`${dir}/usage.json`, 'utf8')) : {};
  const sessions: Session[] = [], details: string[] = [];
  const totals = new Map<string, { exact: number; n: number; recall: number; precision: number }>();
  for (const size of SIZES) {
    const sys = generate(size), doc = parse(toDgm(sys)).doc, qs = questions(size, sys, doc);
    for (const arm of ARMS) {
      const session = `${arm}-${size}`, file = `${dir}/${session}/answers.md`;
      const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
      const parts = new Map([...text.matchAll(/^## Q(\d+)\s*\n([\s\S]*?)(?=^## Q\d+|$(?![\s\S]))/gm)].map(m => [+m[1], m[2]]));
      const grades = qs.map((q, i) => parts.has(i + 1) ? grade(q, sys, parts.get(i + 1)!) : { precision: 0, recall: 0, exact: false, note: 'no answer' });
      for (const [i, g] of grades.entries()) {
        const t = totals.get(`${size}|${qs[i].tier}|${arm}`) ?? { exact: 0, n: 0, recall: 0, precision: 0 };
        t.n++; t.exact += +g.exact; t.recall += g.recall; t.precision += g.precision;
        totals.set(`${size}|${qs[i].tier}|${arm}`, t);
        if (!g.exact) details.push(`- \`${session}\` ${qs[i].id}: recall ${pct(g.recall)}, precision ${pct(g.precision)}${g.note ? ' (' + g.note.slice(0, 120) + ')' : ''}`);
      }
      sessions.push({ size, arm, n: qs.length, exact: grades.filter(g => g.exact).length,
        recall: grades.reduce((a, g) => a + g.recall, 0) / qs.length, precision: grades.reduce((a, g) => a + g.precision, 0) / qs.length, ...usage[session] });
    }
  }
  return { sessions, details, totals };
}

const rel = (dir: string) => dir.replace(/^.*?docs\//, '').replace(/\/$/, '');

/**
 * Grade one run (`--grade dir`) or several (`--grade "Model A=dir1,dir2,dir3;Model B=dir4"`), and replace the
 * live-results part of docs/structure-bench.md. Several runs get a summary across runs, then each run's table.
 */
function gradeSessions(spec: string) {
  const groups = spec.split(';').map(g => { const [label, dirs] = g.includes('=') ? g.split('=') : ['', g]; return { label: label.trim(), dirs: dirs.split(',').map(d => d.trim()).filter(Boolean) }; });
  const runs = groups.flatMap(g => g.dirs.map(dir => ({ label: g.label, dir, ...gradeRun(dir) })));
  const runTable = (r: typeof runs[number]) => `| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
${r.sessions.map(s => `| ${s.size} | ${s.arm} | ${s.exact}/${s.n} | ${pct(s.recall)} | ${pct(s.precision)} | ${s.tokens ?? ''} | ${s.tools ?? ''} | ${s.seconds !== undefined ? s.seconds.toFixed(0) + ' s' : ''} |`).join('\n')}`;
  const tierTable = (list: typeof runs) => {
    const lines: string[] = [];
    for (const size of SIZES) for (const tier of TIERS) {
      const cells = ARMS.map(arm => {
        const t = list.flatMap(r => r.totals.get(`${size}|${tier}|${arm}`) ?? []).reduce((a, t) => ({ exact: a.exact + t.exact, n: a.n + t.n, recall: a.recall + t.recall, precision: a.precision + t.precision }), { exact: 0, n: 0, recall: 0, precision: 0 });
        return t.n ? `${t.exact}/${t.n} (${pct(t.recall / t.n)} / ${pct(t.precision / t.n)})` : '';
      });
      lines.push(`| ${size} | ${tier} | ${cells.join(' | ')} |`);
    }
    return `| Services | Tier | ${ARMS.join(' | ')} |\n|---:|---|${ARMS.map(() => '---:').join('|')}|\n${lines.join('\n')}`;
  };
  const link = (dir: string) => `[\`${rel(dir)}\`](${rel(dir)})${existsSync(dir + '/README.md') ? ` ([notes](${rel(dir)}/README.md))` : ''}`;
  const intro = `Each session read its system once and answered every question in order; the last question applies fifteen changes.
Sessions in the prose, Mermaid and dgm arms could only read their one file. The tool arm could only run \`dgm outline\`,
\`dgm query\` and \`dgm patch\`. Tokens, tool calls and time are as reported for each session; session tokens include a
fixed overhead of roughly 60k per session (the agent's own instructions), so compare differences. Answers may name a
component by id or by its name as written.`;
  let md: string;
  if (runs.length === 1) {
    const r = runs[0];
    md = `## Live results: one agent session per arm and size

${intro} One session per cell. Answers and usage: ${link(r.dir)}.

${runTable(r)}

Per tier, exact answers (mean recall / mean precision):

${tierTable([r])}

Answers that were not exact:

${r.details.join('\n') || 'None.'}
`;
  } else {
    const summary: string[] = [];
    for (const g of groups) for (const size of SIZES) for (const arm of ARMS) {
      const cells = runs.filter(r => r.label === g.label).map(r => r.sessions.find(s => s.size === size && s.arm === arm)!);
      const secs = cells.map(s => s.seconds ?? NaN), toks = cells.map(s => s.tokens ?? NaN);
      const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
      summary.push(`| ${size} | ${g.label} | ${arm} | ${cells.length} | ${cells.reduce((a, s) => a + s.exact, 0)}/${cells.reduce((a, s) => a + s.n, 0)} | ${pct(mean(cells.map(s => s.recall)))} | ${mean(secs).toFixed(0)} s | ${Math.min(...secs).toFixed(0)}–${Math.max(...secs).toFixed(0)} s | ${Math.round(mean(toks))} |`);
    }
    md = `## Live results: repeated runs

${intro} Each run is a fresh set of twelve sessions, one per arm and size.

| Services | Set | Arm | Runs | Exact | Mean recall | Mean time | Time range | Mean session tokens |
|---:|---|---|---:|---:|---:|---:|---:|---:|
${summary.join('\n')}

${groups.map(g => `Per tier, exact answers across ${g.label ? g.label + "'s" : 'all'} runs (mean recall / mean precision):

${tierTable(runs.filter(r => r.label === g.label))}`).join('\n\n')}

${runs.map((r, i) => `### Run ${i + 1}${r.label ? ` (${r.label})` : ''}: ${link(r.dir)}

${runTable(r)}

Answers that were not exact:

${r.details.join('\n') || 'None.'}`).join('\n\n')}
`;
  }
  const out = fileURLToPath(new URL('../../../docs/structure-bench.md', import.meta.url));
  const doc0 = readFileSync(out, 'utf8');
  if (!flag('no-write')) writeFileSync(out, doc0.split(/^## Live results/m)[0] + md);
  console.log(md);
}

if (opt('export', '')) exportSessions(opt('export', ''));
else if (opt('grade', '')) gradeSessions(opt('grade', ''));
else if (flag('plan') || flag('yes') || flag('show')) await live(); else offline();
