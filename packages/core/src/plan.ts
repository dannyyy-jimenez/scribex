// Intents: one high-level goal split into diagrams that agents can build at the same time.
//
// Each diagram in an intent names, after `intent: KEY`,
//   task: shipping            its own key in the intent
//   needs: subtotal, tax      the tasks that must be delivered first (none: it can start at once)
//   repo: api                 optional, for intents that span repositories
//   owns: src/ship.ts, test/  the files and folders (ending in /) only this task changes
//   check: pnpm test ship     the test that proves this task works on its own
//   covers: S3, S4            the steps of the intent's spec this task delivers
// A code diagram's bindings add to `owns` (change=new or edited) and declare what it reads (change=existing).
//
// The spec is the one diagram of the intent without a task: the high-level design. Its messages marked [step=S1]
// are the work to split; the rest is context. With a spec, every step must be covered by exactly one task.
//
// planIntent() accepts a set only when every task can be handed to its own agent:
//   no cycles, no unknown or self needs, a check for every task, one intent key,
//   no file two tasks could change at the same time, no file a task reads while another is still changing it,
//   no call into another task's file to a method that task's design does not define,
//   and, with a spec, every step covered by exactly one task.
// It then groups the tasks into waves: every task in a wave can run in parallel with the rest of that wave.
import { coding } from './coding.ts';
import type { Doc } from './types.ts';

export interface PlanTask {
  key: string;
  title: string;
  repo: string;
  needs: string[];
  /** files (and folders, ending in /) this task changes, repository-relative */
  owns: string[];
  /** files this task's code bindings use without changing */
  reads: string[];
  check: string;
  /** the spec steps this task delivers */
  covers: string[];
  /** the caller's name for the diagram (a stored diagram's id, a file path), when given */
  ref?: string;
}

export interface SpecStep { id: string; from: string; to: string; label: string }
export interface Spec { title: string; steps: SpecStep[]; ref?: string }

export interface Plan {
  intent: string;
  /** the high-level design the tasks split up, when the intent has one */
  spec?: Spec;
  tasks: PlanTask[];
  /** dependency waves: every task in a wave can run at the same time as the others in it */
  waves: string[][];
  /** the most tasks that can be worked on at once */
  width: number;
  /** tasks to hand out now: not done, and every task they need is done */
  ready: string[];
  done: string[];
}

/** Everything wrong with an intent, all at once, so an agent can fix the split in one pass. */
export class PlanError extends Error {
  constructor(readonly problems: string[]) { super(problems.join('\n')); this.name = 'PlanError'; }
}

const KEY = /^[A-Za-z0-9][\w.-]*$/;
const list = (v: string | undefined) => [...new Set((v ?? '').split(',').map(s => s.trim()).filter(Boolean))];

/** The planning fields of one diagram, or a list of what is missing or malformed. */
export function intentTask(doc: Doc, ref?: string): { task?: PlanTask; problems: string[] } {
  const name = ref ? ` (${ref})` : '';
  const problems: string[] = [];
  const key = doc.meta.task?.trim() ?? '';
  const who = key || `diagram${name}`;
  if (!doc.meta.intent?.trim()) problems.push(`${who}: no intent: line, so it is not part of an intent`);
  if (!key) problems.push(`diagram${name}: no task: key (give it a short name, unique in the intent)`);
  else if (!KEY.test(key)) problems.push(`${key}: task keys start with a letter or digit, then letters, digits, '-', '_' or '.'`);
  const check = doc.meta.check?.trim() ?? '';
  if (!check) problems.push(`${who}: no check: (name the test that proves this task works on its own)`);
  const repo = doc.meta.repo?.trim() || '.';
  const needs = list(doc.meta.needs);
  for (const n of needs) if (!KEY.test(n)) problems.push(`${who}: needs '${n}' is not a task key; keys start with a letter or digit`);
  if (needs.includes(key)) problems.push(`${who}: needs itself`);
  const covers = list(doc.meta.covers);
  const owns = new Set<string>(), reads = new Set<string>();
  for (const f of list(doc.meta.owns)) {
    const p = filePath(f);
    if (p) owns.add(p); else problems.push(`${who}: owns '${f}' is not a relative path inside the repository`);
  }
  try {
    for (const f of coding(doc)?.files ?? []) (f.change === 'existing' ? reads : owns).add(f.path);
  } catch (e) {
    problems.push(`${who}: ${(e as Error).message}`);
  }
  for (const f of owns) reads.delete(f);
  if (problems.length) return { problems };
  return {
    problems,
    task: { key, title: doc.meta.title?.trim() || key, repo, needs, owns: [...owns], reads: [...reads], check, covers, ...(ref ? { ref } : {}) },
  };
}

function filePath(f: string): string | undefined {
  const p = f.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').some(s => s === '..' || s === '.')) return undefined;
  return p;
}

/** The steps of a spec: messages marked [step=…], in order, with who sends them to whom. */
export function specSteps(doc: Doc): SpecStep[] {
  const name = (id: string) => doc.nodes.get(id)?.label.split('|')[0].trim() || id;
  return [...doc.edges.values()].filter(e => e.style?.step).map(e => ({ id: e.style!.step!, from: name(e.from), to: name(e.to), label: e.label ?? '' }));
}

/** method names a design binds to each file, from its code bindings */
function methodsByFile(doc: Doc): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  try {
    for (const st of coding(doc)?.steps ?? []) if (st.file && st.method) {
      const k = st.file.toLowerCase();
      if (!out.has(k)) out.set(k, new Set());
      out.get(k)!.add(st.method);
    }
  } catch { /* reported by intentTask */ }
  return out;
}

/** true when owned path a contains or equals path b (a folder ends in /) */
const covers = (a: string, b: string) => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y || (x.endsWith('/') && y.startsWith(x)) || (y.endsWith('/') && x.startsWith(y));
};

/**
 * Check an intent and split it into waves. `done` lists the tasks whose checks already pass.
 * Throws PlanError listing every problem; never returns a plan agents could collide on.
 */
export function planIntent(items: readonly { doc: Doc; ref?: string }[], done: readonly string[] = []): Plan {
  const problems: string[] = [];
  if (!items.length) throw new PlanError(['an intent needs at least one diagram']);
  const tasks: PlanTask[] = [];
  const designs = new Map<string, Doc>();
  const specs: { doc: Doc; ref?: string }[] = [];
  for (const item of items) {
    const { doc, ref } = item;
    // the diagram without a task is the intent's spec, unless it carries task fields (then the task key is missing)
    const m = doc.meta;
    if (!m.task?.trim() && m.intent?.trim() && !m.check && !m.needs && !m.owns && !m.covers && !m.repo) { specs.push(item); continue; }
    const r = intentTask(doc, ref);
    problems.push(...r.problems);
    if (r.task) { tasks.push(r.task); designs.set(r.task.key, doc); }
  }
  if (!tasks.length && !problems.length) problems.push('an intent needs at least one task: a diagram with task: and check:');
  const intents = new Map<string, string[]>();
  for (const { doc, ref } of items) {
    const e = doc.meta.intent?.trim();
    if (e) intents.set(e, [...(intents.get(e) ?? []), doc.meta.task?.trim() || ref || '?']);
  }
  if (intents.size > 1) problems.push(`one plan, one intent: found ${[...intents].map(([e, t]) => `${e} (${t.join(', ')})`).join(' and ')}`);
  const byKey = new Map<string, PlanTask>();
  for (const t of tasks) {
    if (byKey.has(t.key)) problems.push(`${t.key}: two diagrams use this task key`);
    byKey.set(t.key, t);
  }
  for (const t of tasks) for (const n of t.needs)
    if (!byKey.has(n) && n !== t.key) problems.push(`${t.key}: needs '${n}', which is not a task in this intent`);

  // waves by longest chain of needs; whatever is left after peeling is on or behind a cycle
  const pending = new Map(tasks.map(t => [t.key, new Set(t.needs.filter(n => byKey.has(n) && n !== t.key))]));
  const waves: string[][] = [];
  let wave = [...pending].filter(([, n]) => !n.size).map(([k]) => k);
  while (wave.length) {
    waves.push(wave.sort());
    for (const k of wave) pending.delete(k);
    wave = [...pending].filter(([, n]) => [...n].every(x => !pending.has(x))).map(([k]) => k);
  }
  if (pending.size) {
    // every task left needs another task left: follow those links until one repeats
    let k = [...pending.keys()][0];
    const path = new Map<string, number>();
    while (!path.has(k)) { path.set(k, path.size); k = [...pending.get(k)!].find(x => pending.has(x))!; }
    const loop = [...path.keys()].slice(path.get(k));
    problems.push(`cycle: ${[...loop, k].join(' -> ')} (a task cannot wait for itself; merge these tasks or move the shared part into its own task)`);
  }

  // ordered(a, b): a is delivered before b starts, so they never run at the same time
  const before = new Map<string, Set<string>>();
  const upstream = (k: string): Set<string> => {
    if (before.has(k)) return before.get(k)!;
    const s = new Set<string>();
    before.set(k, s); // set first, so a cycle ends instead of recursing forever
    for (const n of byKey.get(k)?.needs ?? []) if (byKey.has(n) && n !== k) { s.add(n); for (const x of upstream(n)) s.add(x); }
    return s;
  };
  for (const t of tasks) upstream(t.key);
  const ordered = (a: string, b: string) => !!before.get(b)?.has(a) || !!before.get(a)?.has(b);

  // one problem per task pair, not one per file: 200 tasks × 100 shared files must not become millions of lines
  const MAX_LISTED = 40;
  const started = Date.now();
  const BUDGET_MS = 2000;
  // out of time: stop checking, and never approve a plan whose checks did not all run
  let stopped = false;
  const overBudget = () => (stopped ||= Date.now() - started > BUDGET_MS);
  let extra = 0;
  const pushListed = (message: string) => {
    if (problems.length < MAX_LISTED) problems.push(message);
    else extra++;
  };
  const pairHits = new Map<string, string>();
  const pairOf = (a: string, b: string) => {
    const ia = tasks.findIndex(t => t.key === a), ib = tasks.findIndex(t => t.key === b);
    return ia <= ib ? `${a}\0${b}` : `${b}\0${a}`;
  };
  const notePair = (a: string, b: string, phrase: string) => {
    if (a === b || ordered(a, b)) return;
    const k = pairOf(a, b);
    if (!pairHits.has(k)) pairHits.set(k, phrase);
  };
  const folders = new Map<string, { task: string; path: string }[]>();
  const exact = new Map<string, { task: string; path: string }[]>();
  for (const t of tasks) for (const p of t.owns) {
    const rec = { task: t.key, path: p };
    const bucket = (p.endsWith('/') ? folders : exact);
    const k = t.repo + '\0' + (p.endsWith('/') ? '' : p.toLowerCase());
    const arr = bucket.get(k) ?? []; arr.push(rec); bucket.set(k, arr);
    if (p.endsWith('/')) { const list = folders.get(t.repo) ?? []; list.push(rec); folders.set(t.repo, list); }
  }
  for (const arr of exact.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++)
    notePair(arr[i].task, arr[j].task, arr[i].path);
  const sameFolder = new Map<string, { task: string; path: string }[]>();
  for (const t of tasks) for (const p of t.owns) if (p.endsWith('/')) {
    const k = t.repo + '\0' + p.toLowerCase();
    const arr = sameFolder.get(k) ?? []; arr.push({ task: t.key, path: p }); sameFolder.set(k, arr);
  }
  for (const arr of sameFolder.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++)
    notePair(arr[i].task, arr[j].task, arr[i].path);
  for (const t of tasks) for (const p of t.owns) for (const folder of folders.get(t.repo) ?? []) {
    if (folder.task === t.key) continue;
    if (covers(folder.path, p) && folder.path.toLowerCase() !== p.toLowerCase()) notePair(folder.task, t.key, `${folder.path} and ${p}`);
  }
  for (const [k, phrase] of pairHits) {
    const [a, b] = k.split('\0');
    const repo = tasks.find(t => t.key === a)!.repo;
    pushListed(`${a} and ${b} could both change ${where(repo, phrase)} at the same time: give it to one task, or make one need the other`);
  }
  const ownerOf = (repo: string, file: string): string[] => {
    const out = (exact.get(repo + '\0' + file.toLowerCase()) ?? []).map(r => r.task);
    for (const folder of folders.get(repo) ?? []) if (file.toLowerCase().startsWith(folder.path.toLowerCase())) out.push(folder.task);
    return [...new Set(out)];
  };
  reads: for (const a of tasks) for (const f of a.reads) {
    if (overBudget()) break reads;
    for (const owner of ownerOf(a.repo, f)) {
      if (owner === a.key || before.get(a.key)?.has(owner)) continue;
      pushListed(`${a.key} uses ${where(a.repo, f)}, which ${owner} changes: add needs: ${owner} to ${a.key}`);
    }
  }

  // a call into a file another task owns must use a method that task's design binds to that file
  const methods = new Map([...designs].map(([k, d]) => [k, methodsByFile(d)]));
  for (const a of tasks) {
    if (overBudget()) break;
    const calls = methodsByFile(designs.get(a.key)!);
    for (const f of a.reads) for (const b of tasks) {
      if (a === b || a.repo !== b.repo || !b.owns.some(x => x.toLowerCase() === f.toLowerCase())) continue;
      const defined = methods.get(b.key)!.get(f.toLowerCase());
      if (!defined?.size) continue;
      for (const m of calls.get(f.toLowerCase()) ?? []) if (!defined.has(m))
        pushListed(`${a.key} calls ${m} in ${where(a.repo, f)}, but ${b.key}'s design has no ${m} there (it has ${[...defined].join(', ')})`);
    }
  }

  // the spec: every step covered by exactly one task
  let spec: Spec | undefined;
  if (specs.length > 1) problems.push(`two specs: ${specs.map(x => x.ref ?? x.doc.meta.title ?? '?').join(' and ')} (only the spec leaves out task:)`);
  else if (specs.length) {
    const { doc, ref } = specs[0];
    const steps = specSteps(doc);
    spec = { title: doc.meta.title?.trim() || 'spec', steps, ...(ref ? { ref } : {}) };
    const owner = new Map<string, string[]>();
    for (const st of steps) {
      if (owner.has(st.id)) problems.push(`spec: two messages are step ${st.id}`);
      owner.set(st.id, []);
    }
    if (!steps.length) problems.push('spec: no steps; mark the messages tasks deliver with [step=S1], [step=S2] …');
    for (const t of tasks) {
      if (!t.covers.length && steps.length) problems.push(`${t.key} covers no step of the spec: add covers: with the steps it delivers`);
      for (const c of t.covers) {
        if (owner.has(c)) owner.get(c)!.push(t.key);
        else problems.push(`${t.key} covers ${c}, which is not a step of the spec`);
      }
    }
    for (const st of steps) {
      const by = [...new Set(owner.get(st.id) ?? [])];
      const what = `${st.id} (${st.from} → ${st.to}${st.label ? ': ' + st.label : ''})`;
      if (!by.length) problems.push(`${what} is covered by no task: add it to one task's covers:`);
      else if (by.length > 1) problems.push(`${what} is covered by ${by.join(' and ')}: give each step to one task`);
    }
  } else for (const t of tasks) if (t.covers.length)
    problems.push(`${t.key} covers ${t.covers.join(', ')}, but the plan has no spec: include the intent's spec (its diagram without task:), or remove covers:`);

  const doneSet = new Set(done);
  for (const k of doneSet) {
    if (!byKey.has(k)) problems.push(`done: '${k}' is not a task in this intent`);
    else for (const n of byKey.get(k)!.needs) if (!doneSet.has(n)) problems.push(`done: ${k} cannot be done before ${n}, which it needs`);
  }
  if (extra) problems.push(`and ${extra} more`);
  if (stopped) problems.push('planning stopped before every check ran: this intent is too large to check within the time budget; split it into smaller plans');
  if (problems.length) throw new PlanError([...new Set(problems)]);
  const ready = waves.flat().filter(k => !doneSet.has(k) && byKey.get(k)!.needs.every(n => doneSet.has(n)));
  return {
    intent: [...intents.keys()][0],
    ...(spec ? { spec } : {}),
    tasks: waves.flat().map(k => byKey.get(k)!),
    waves,
    width: Math.max(...waves.map(w => w.length)),
    ready,
    done: waves.flat().filter(k => doneSet.has(k)),
  };
}

const where = (repo: string, f: string) => (repo === '.' ? f : `${repo}:${f}`);

/** Quote only when the parser would not read the bare word as an id (meta keys, keywords, anything outside the id pattern). */
const quoteKey = (k: string) => (/^[A-Za-z0-9_][\w.-]*$/.test(k) && !['group', 'subgraph', 'intent', 'direction', 'title', 'goal', 'theme', 'spacing', 'type', 'consumers', 'focus', 'note'].includes(k.toLowerCase()) ? k : JSON.stringify(k));
const text = (s: string) => s.replace(/[|[\]\n]/g, ' ').trim();

/**
 * The plan as a Scribex flowchart: one column per wave, an arrow from each task to the tasks it unblocks.
 * Done tasks are drawn in the compute colour and ready tasks are highlighted.
 */
export function planSource(plan: Plan): string {
  const done = new Set(plan.done), ready = new Set(plan.ready);
  const repos = new Set(plan.tasks.map(t => t.repo));
  const out = [
    `title: ${text(plan.intent)} · ${plan.tasks.length} task${plan.tasks.length === 1 ? '' : 's'} in ${plan.waves.length} wave${plan.waves.length === 1 ? '' : 's'}`,
    'direction: right', '',
  ];
  const byKey = new Map(plan.tasks.map(t => [t.key, t]));
  plan.waves.forEach((w, i) => {
    // `_wave1` cannot collide with a task key: task keys cannot start with '_'
    out.push(`group _wave${i + 1}: Wave ${i + 1} · ${w.length === 1 ? '1 agent' : `${w.length} agents in parallel`} {`);
    for (const k of w) {
      const t = byKey.get(k)!;
      const detail = [repos.size > 1 ? t.repo : '', t.covers.length ? t.covers.join(', ') : '', `${t.owns.length} file${t.owns.length === 1 ? '' : 's'}`, done.has(k) ? 'done' : ready.has(k) ? 'ready' : ''].filter(Boolean).join(' · ');
      const attrs = [done.has(k) ? 'compute' : 'api', ready.has(k) ? 'highlight' : ''].filter(Boolean).join(', ');
      out.push(`  ${quoteKey(k)}: ${text(t.title)} | ${detail} [${attrs}]`);
    }
    out.push('}');
  });
  out.push('');
  for (const t of plan.tasks) for (const n of t.needs) out.push(`${quoteKey(n)} -> ${quoteKey(t.key)}`);
  return out.join('\n').trimEnd() + '\n';
}

/** A short plain-text account of a plan, for agents: waves, what to start now, and each task's contract. */
export function planText(plan: Plan): string {
  const lines = [
    `intent: ${plan.intent}`,
    `${plan.tasks.length} task${plan.tasks.length === 1 ? '' : 's'} in ${plan.waves.length} wave${plan.waves.length === 1 ? '' : 's'}; up to ${plan.width} agent${plan.width === 1 ? '' : 's'} at once`,
    ...plan.waves.map((w, i) => `wave ${i + 1}: ${w.join(', ')}`),
    `ready now: ${plan.ready.length ? plan.ready.join(', ') : plan.done.length === plan.tasks.length ? 'none (every task is done)' : 'none'}`,
    ...(plan.done.length ? [`done: ${plan.done.join(', ')}`] : []),
    ...(plan.spec ? [`spec: ${plan.spec.title}${plan.spec.ref ? ` (diagram ${plan.spec.ref})` : ''}; ${plan.spec.steps.length} step${plan.spec.steps.length === 1 ? '' : 's'}, each covered by one task`] : []),
    '',
  ];
  for (const t of plan.tasks) {
    lines.push(`task ${t.key}${t.ref ? ` (diagram ${t.ref})` : ''}: ${t.title}`);
    if (t.repo !== '.') lines.push(`  repo: ${t.repo}`);
    if (t.covers.length) lines.push(`  covers: ${t.covers.join(', ')}`);
    lines.push(`  needs: ${t.needs.length ? t.needs.join(', ') : 'nothing; can start now'}`);
    lines.push(`  owns: ${t.owns.length ? t.owns.join(', ') : 'no files declared'}`);
    if (t.reads.length) lines.push(`  reads: ${t.reads.join(', ')}`);
    lines.push(`  check: ${t.check}`);
  }
  return lines.join('\n');
}
