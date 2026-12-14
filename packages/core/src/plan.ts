// Epics: one high-level goal split into diagrams that agents can build at the same time.
//
// Each diagram in an epic names, after `epic: KEY`,
//   task: shipping            its own key in the epic
//   needs: subtotal, tax      the tasks that must be delivered first (none: it can start at once)
//   repo: api                 optional, for epics that span repositories
//   owns: src/ship.ts, test/  the files and folders (ending in /) only this task changes
//   check: pnpm test ship     the test that proves this task works on its own
// A code diagram's bindings add to `owns` (change=new or edited) and declare what it reads (change=existing).
//
// planEpic() accepts a set only when every task can be handed to its own agent:
//   no cycles, no unknown or self needs, a check for every task, one epic key,
//   no file two tasks could change at the same time, and no file a task reads while another is still changing it.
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
  /** the caller's name for the diagram (a stored diagram's id, a file path), when given */
  ref?: string;
}

export interface Plan {
  epic: string;
  tasks: PlanTask[];
  /** dependency waves: every task in a wave can run at the same time as the others in it */
  waves: string[][];
  /** the most tasks that can be worked on at once */
  width: number;
  /** tasks to hand out now: not done, and every task they need is done */
  ready: string[];
  done: string[];
}

/** Everything wrong with an epic, all at once, so an agent can fix the split in one pass. */
export class PlanError extends Error {
  constructor(readonly problems: string[]) { super(problems.join('\n')); this.name = 'PlanError'; }
}

const KEY = /^[A-Za-z0-9][\w.-]*$/;
const list = (v: string | undefined) => [...new Set((v ?? '').split(',').map(s => s.trim()).filter(Boolean))];

/** The planning fields of one diagram, or a list of what is missing or malformed. */
export function epicTask(doc: Doc, ref?: string): { task?: PlanTask; problems: string[] } {
  const name = ref ? ` (${ref})` : '';
  const problems: string[] = [];
  const key = doc.meta.task?.trim() ?? '';
  const who = key || `diagram${name}`;
  if (!doc.meta.epic?.trim()) problems.push(`${who}: no epic: line, so it is not part of an epic`);
  if (!key) problems.push(`diagram${name}: no task: key (give it a short name, unique in the epic)`);
  else if (!KEY.test(key)) problems.push(`${key}: task keys use letters, digits, '-', '_' and '.'`);
  const check = doc.meta.check?.trim() ?? '';
  if (!check) problems.push(`${who}: no check: (name the test that proves this task works on its own)`);
  const repo = doc.meta.repo?.trim() || '.';
  const needs = list(doc.meta.needs);
  for (const n of needs) if (!KEY.test(n)) problems.push(`${who}: needs '${n}' is not a task key`);
  if (needs.includes(key)) problems.push(`${who}: needs itself`);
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
    task: { key, title: doc.meta.title?.trim() || key, repo, needs, owns: [...owns], reads: [...reads], check, ...(ref ? { ref } : {}) },
  };
}

function filePath(f: string): string | undefined {
  const p = f.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').some(s => s === '..' || s === '.')) return undefined;
  return p;
}

/** true when owned path a contains or equals path b (a folder ends in /) */
const covers = (a: string, b: string) => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y || (x.endsWith('/') && y.startsWith(x)) || (y.endsWith('/') && x.startsWith(y));
};

/**
 * Check an epic and split it into waves. `done` lists the tasks whose checks already pass.
 * Throws PlanError listing every problem; never returns a plan agents could collide on.
 */
export function planEpic(items: readonly { doc: Doc; ref?: string }[], done: readonly string[] = []): Plan {
  const problems: string[] = [];
  if (!items.length) throw new PlanError(['an epic needs at least one diagram']);
  const tasks: PlanTask[] = [];
  for (const { doc, ref } of items) {
    const r = epicTask(doc, ref);
    problems.push(...r.problems);
    if (r.task) tasks.push(r.task);
  }
  const epics = new Map<string, string[]>();
  for (const { doc, ref } of items) {
    const e = doc.meta.epic?.trim();
    if (e) epics.set(e, [...(epics.get(e) ?? []), doc.meta.task?.trim() || ref || '?']);
  }
  if (epics.size > 1) problems.push(`one plan, one epic: found ${[...epics].map(([e, t]) => `${e} (${t.join(', ')})`).join(' and ')}`);
  const byKey = new Map<string, PlanTask>();
  for (const t of tasks) {
    if (byKey.has(t.key)) problems.push(`${t.key}: two diagrams use this task key`);
    byKey.set(t.key, t);
  }
  for (const t of tasks) for (const n of t.needs)
    if (!byKey.has(n) && n !== t.key) problems.push(`${t.key}: needs '${n}', which is not a task in this epic`);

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

  for (let i = 0; i < tasks.length; i++) for (let j = i + 1; j < tasks.length; j++) {
    const a = tasks[i], b = tasks[j];
    if (a.repo !== b.repo || ordered(a.key, b.key)) continue;
    for (const f of a.owns) {
      const g = b.owns.find(x => covers(f, x));
      if (g) problems.push(`${a.key} and ${b.key} could both change ${where(a.repo, f === g ? f : `${f} and ${g}`)} at the same time: give it to one task, or make one need the other`);
    }
  }
  for (const a of tasks) for (const f of a.reads) for (const b of tasks) {
    if (a === b || a.repo !== b.repo || before.get(a.key)?.has(b.key)) continue;
    if (b.owns.some(x => covers(x, f))) problems.push(`${a.key} uses ${where(a.repo, f)}, which ${b.key} changes: add needs: ${b.key} to ${a.key}`);
  }

  const doneSet = new Set(done);
  for (const k of doneSet) {
    if (!byKey.has(k)) problems.push(`done: '${k}' is not a task in this epic`);
    else for (const n of byKey.get(k)!.needs) if (!doneSet.has(n)) problems.push(`done: ${k} cannot be done before ${n}, which it needs`);
  }
  if (problems.length) throw new PlanError([...new Set(problems)]);
  const ready = waves.flat().filter(k => !doneSet.has(k) && byKey.get(k)!.needs.every(n => doneSet.has(n)));
  return {
    epic: [...epics.keys()][0],
    tasks: waves.flat().map(k => byKey.get(k)!),
    waves,
    width: Math.max(...waves.map(w => w.length)),
    ready,
    done: waves.flat().filter(k => doneSet.has(k)),
  };
}

const where = (repo: string, f: string) => (repo === '.' ? f : `${repo}:${f}`);

const quoteKey = (k: string) => (/^[A-Za-z_][\w-]*$/.test(k) && !['end', 'group', 'subgraph', 'epic', 'direction', 'title', 'goal', 'theme', 'spacing', 'type', 'consumers', 'focus', 'note'].includes(k.toLowerCase()) ? k : JSON.stringify(k));
const text = (s: string) => s.replace(/[|[\]\n]/g, ' ').trim();

/**
 * The plan as a Scribex flowchart: one column per wave, an arrow from each task to the tasks it unblocks.
 * Done tasks are drawn in the compute colour and ready tasks are highlighted.
 */
export function planSource(plan: Plan): string {
  const done = new Set(plan.done), ready = new Set(plan.ready);
  const repos = new Set(plan.tasks.map(t => t.repo));
  const out = [
    `title: ${text(plan.epic)} · ${plan.tasks.length} task${plan.tasks.length === 1 ? '' : 's'} in ${plan.waves.length} wave${plan.waves.length === 1 ? '' : 's'}`,
    'direction: right', '',
  ];
  const byKey = new Map(plan.tasks.map(t => [t.key, t]));
  plan.waves.forEach((w, i) => {
    out.push(`group wave${i + 1}: Wave ${i + 1} · ${w.length === 1 ? '1 agent' : `${w.length} agents in parallel`} {`);
    for (const k of w) {
      const t = byKey.get(k)!;
      const detail = [repos.size > 1 ? t.repo : '', `${t.owns.length} file${t.owns.length === 1 ? '' : 's'}`, done.has(k) ? 'done' : ready.has(k) ? 'ready' : ''].filter(Boolean).join(' · ');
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
    `epic: ${plan.epic}`,
    `${plan.tasks.length} task${plan.tasks.length === 1 ? '' : 's'} in ${plan.waves.length} wave${plan.waves.length === 1 ? '' : 's'}; up to ${plan.width} agent${plan.width === 1 ? '' : 's'} at once`,
    ...plan.waves.map((w, i) => `wave ${i + 1}: ${w.join(', ')}`),
    `ready now: ${plan.ready.length ? plan.ready.join(', ') : plan.done.length === plan.tasks.length ? 'none (every task is done)' : 'none'}`,
    ...(plan.done.length ? [`done: ${plan.done.join(', ')}`] : []),
    '',
  ];
  for (const t of plan.tasks) {
    lines.push(`task ${t.key}${t.ref ? ` (diagram ${t.ref})` : ''}: ${t.title}`);
    if (t.repo !== '.') lines.push(`  repo: ${t.repo}`);
    lines.push(`  needs: ${t.needs.length ? t.needs.join(', ') : 'nothing; can start now'}`);
    lines.push(`  owns: ${t.owns.length ? t.owns.join(', ') : 'no files declared'}`);
    if (t.reads.length) lines.push(`  reads: ${t.reads.join(', ')}`);
    lines.push(`  check: ${t.check}`);
  }
  return lines.join('\n');
}
