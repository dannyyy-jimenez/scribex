import type { Doc, Op } from './types.ts';
import { emptyDoc } from './types.ts';
import { apply, clone } from './apply.ts';
import { versionOf } from './diff.ts';

/**
 * Hybrid logical clock. Keys sort lexicographically in causal order:
 *   <ms base36, 9><counter base36, 4><actor>
 * so commits can live in any ordered KV (DO SQLite, D1, R2 listings) and be range-scanned.
 */
export class HLC {
  private ms = 0;
  private n = 0;
  constructor(readonly actor: string, private now: () => number = Date.now) {
    if (!/^[\w-]{1,32}$/.test(actor)) throw new Error('actor must match [\\w-]{1,32}');
  }
  next(): string {
    const t = this.now();
    if (t > this.ms) { this.ms = t; this.n = 0; } else this.n++;
    return HLC.key(this.ms, this.n, this.actor);
  }
  /** Merge a remote key so our next key sorts after it. */
  observe(key: string): void {
    const { ms, n } = HLC.parse(key);
    if (ms > this.ms || (ms === this.ms && n > this.n)) { this.ms = ms; this.n = n; }
  }
  static key(ms: number, n: number, actor: string): string {
    return ms.toString(36).padStart(9, '0') + n.toString(36).padStart(4, '0') + actor;
  }
  static parse(key: string): { ms: number; n: number; actor: string } {
    return { ms: parseInt(key.slice(0, 9), 36), n: parseInt(key.slice(9, 13), 36), actor: key.slice(13) };
  }
}

export interface Commit {
  key: string;
  /** version (hash) of the doc this commit was made against */
  parent: string;
  /** version after applying */
  version: string;
  ops: Op[];
  msg?: string;
}

export function commit(doc: Doc, ops: Op[], clock: HLC, msg?: string): { doc: Doc; commit: Commit; problems: string[] } {
  const parent = versionOf(doc);
  const next = clone(doc);
  const problems = apply(next, ops);
  const c: Commit = { key: clock.next(), parent, version: versionOf(next), ops };
  if (msg) c.msg = msg;
  return { doc: next, commit: c, problems };
}

const byKey = (a: Commit, b: Commit) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** Rebuild the doc from commits (any order) up to and including `until` key. Deterministic. */
export function replay(commits: readonly Commit[], opts: { until?: string; from?: { doc: Doc; key: string } } = {}): Doc {
  const doc = opts.from ? clone(opts.from.doc) : emptyDoc();
  for (const c of [...commits].sort(byKey)) {
    if (opts.from && c.key <= opts.from.key) continue;
    if (opts.until && c.key > opts.until) break;
    apply(doc, c.ops);
  }
  return doc;
}

/** Yields the doc after each commit, in key order. */
export function* frames(commits: readonly Commit[]): Generator<{ commit: Commit; doc: Doc }> {
  const doc = emptyDoc();
  for (const c of [...commits].sort(byKey)) {
    apply(doc, c.ops);
    yield { commit: c, doc: clone(doc) };
  }
}
