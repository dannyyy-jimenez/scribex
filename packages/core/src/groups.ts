import type { Diagnostic, Doc } from './types.ts';
import { lineOf } from './loc.ts';

export interface GroupShape {
  /** Deepest parent chain. A cycle counts as its length, so a loop still trips the depth limit. */
  depth: number;
  cycles: string[][];
}

/**
 * Parent chains are walked iteratively (a chain of thousands of groups must not overflow the stack).
 * Each group is coloured once: white, on the current stack, or done.
 */
export function groupShape(doc: Doc): GroupShape {
  const parent = (id: string): string | undefined => {
    const p = doc.groups.get(id)?.parent;
    return p && p !== id && doc.groups.has(p) ? p : undefined;
  };
  const depth = new Map<string, number>();
  const cyclic = new Set<string>();
  const cycles: string[][] = [];
  const color = new Map<string, 0 | 1 | 2>();
  for (const start of doc.groups.keys()) {
    if ((color.get(start) ?? 0) === 2) continue;
    const stack: string[] = [];
    let cur: string | undefined = start;
    let loopAt = -1;
    while (cur && (color.get(cur) ?? 0) !== 2) {
      if (color.get(cur) === 1) { loopAt = stack.indexOf(cur); break; }
      color.set(cur, 1);
      stack.push(cur);
      cur = parent(cur);
    }
    if (loopAt >= 0) {
      const cyc = stack.slice(loopAt);
      if (cyc.length) cycles.push(cyc);
      for (const id of cyc) { cyclic.add(id); color.set(id, 2); }
      let d = 0;
      for (let i = loopAt - 1; i >= 0; i--) { depth.set(stack[i], ++d); color.set(stack[i], 2); }
    } else {
      let d = cur && depth.has(cur) ? depth.get(cur)! : 0;
      for (let i = stack.length - 1; i >= 0; i--) { depth.set(stack[i], ++d); color.set(stack[i], 2); }
    }
  }
  let max = 0;
  for (const n of depth.values()) if (n > max) max = n;
  for (const cyc of cycles) if (cyc.length > max) max = cyc.length;
  return { depth: max, cycles };
}

export function cyclicGroupIds(doc: Doc): Set<string> {
  return new Set(groupShape(doc).cycles.flat());
}

/** One error per parent cycle. Line is the earliest declaration in the cycle. */
export function groupIssues(doc: Doc): Diagnostic[] {
  return groupShape(doc).cycles.map(cyc => ({
    line: Math.min(...cyc.map(id => lineOf(doc.groups.get(id)))),
    col: 1,
    severity: 'error' as const,
    message: `Group cycle: ${cyc.join(' → ')}`,
    hint: 'a group cannot contain itself; drop a parent so the groups form a tree',
  }));
}
