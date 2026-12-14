// Code diagrams: a sequence diagram whose messages are bound to code. A message can carry
//   ref=M1              the ID shown on the arrow and in the contract panel
//   signature="…"       the method it calls, with types
//   types="…"           type definitions or a one-line rule
//   tests="T1 · …"      the acceptance tests for this step
//   file=… change=new|edited|existing method=… vars=…   where it is implemented
// and the document can name `goal:` (one sentence of intent) and `consumers:` (who starts the interaction).
import type { Doc, Edge, Style } from './types.ts';

export interface CodeFile { path: string; change: 'new' | 'edited' | 'existing' }
export interface CodeStep {
  ref: string; edge: string; signature?: string; types?: string; tests?: string;
  file?: string; method?: string; vars: string[];
}
export interface Coding {
  /** caller participants first, then the rest in source order */
  participants: string[];
  consumers: string[];
  files: CodeFile[];
  /** one entry per message with a contract or a file binding, in source order */
  steps: CodeStep[];
  /** message ID → displayed ref (M1, …), for every bound message */
  refs: Map<string, string>;
  /** participants whose bound files are all change=existing: the code they own does not change */
  unchanged: string[];
}

const CHANGES = new Set(['new', 'edited', 'existing']);
const bound = (s: Style | undefined) => !!s && !!(s.ref || s.signature || s.types || s.tests || s.file);

/** The code bindings of a sequence diagram, or undefined when it has none. Throws a readable Error on bad bindings. */
export function coding(doc: Doc): Coding | undefined {
  const edges = [...doc.edges.values()];
  const consumers = doc.meta.consumers?.split(',').map(s => s.trim()).filter(Boolean) ?? [];
  if (!edges.some(e => bound(e.style)) && !consumers.length) return undefined;
  if (doc.meta.type !== 'sequence') throw Error('Code bindings and consumers need type: sequence');
  for (const id of consumers) if (!doc.nodes.has(id)) throw Error('Unknown consumer: ' + id);
  const files = new Map<string, CodeFile>();
  const refs = new Map<string, string>(), used = new Set<string>();
  const steps: CodeStep[] = [];
  for (const e of edges as Edge[]) {
    const s = e.style;
    if (!bound(s)) continue;
    const ref = s!.ref;
    if (ref && (!/^[A-Za-z][\w.-]{0,11}$/.test(ref) || used.has(ref))) throw Error(`Invalid or duplicate ref ${ref} on ${e.id}`);
    if (ref) used.add(ref);
    if (s!.file) {
      const path = s!.file, change = s!.change ?? 'existing';
      if (path.split('/').some(p => !p || p === '.' || p === '..') || /[:\\]/.test(path)) throw Error(`Expected a relative file path on ${e.id}`);
      if (!CHANGES.has(change)) throw Error(`Expected change=new, edited or existing for ${path}`);
      const seen = files.get(path);
      if (seen && seen.change !== change) throw Error(`Conflicting change for ${path}`);
      files.set(path, { path, change: change as CodeFile['change'] });
    }
  }
  // messages without a ref get the next free M number, so every bound message is addressable
  let next = 0;
  for (const e of edges) {
    const s = e.style;
    if (!bound(s)) continue;
    let ref = s!.ref;
    if (!ref) { do next++; while (used.has('M' + next)); ref = 'M' + next; }
    refs.set(e.id, ref);
    steps.push({ ref, edge: e.id, signature: s!.signature, types: s!.types, tests: s!.tests, file: s!.file, method: s!.method,
      vars: !s!.vars || s!.vars === '-' ? [] : s!.vars.split(',').map(v => v.trim()).filter(Boolean) });
  }
  // a message's file is the receiver's code; a reply's (a dashed message) is the sender's
  const owned = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!e.style?.file) continue;
    const who = e.line === 'dashed' ? e.from : e.to;
    if (!owned.has(who)) owned.set(who, new Set());
    owned.get(who)!.add(files.get(e.style.file)!.change);
  }
  const unchanged = [...owned].filter(([, ch]) => ch.size === 1 && ch.has('existing')).map(([id]) => id);
  const others = [...doc.nodes.values()].filter(n => !consumers.includes(n.id) && !(n.shape === 'note' && n.style?.pin)).map(n => n.id);
  return { participants: [...consumers, ...others], consumers, files: [...files.values()], steps, refs, unchanged };
}
