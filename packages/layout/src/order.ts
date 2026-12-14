// Pure building blocks of crossing minimisation, kept separate so their invariants can be property-tested.

/**
 * Crossings between consecutive layers of a layered graph (straight edges between adjacent layers), by
 * accumulation tree counting (Barth, Jünger & Mutzel 2004): O(E log V) per layer pair instead of O(E²).
 * `down[v]` lists v's neighbours in the next layer; `pos[v]` is v's index in its layer. `bit` is scratch space of
 * at least (widest layer + 1) entries.
 */
export function countCrossings(layers: readonly (readonly number[])[], down: readonly (readonly number[])[], pos: ArrayLike<number>, bit?: Int32Array): number {
  let total = 0;
  let width = 0;
  for (const ly of layers) width = Math.max(width, ly.length);
  const tree = bit && bit.length > width ? bit : new Int32Array(width + 1);
  for (let r = 0; r + 1 < layers.length; r++) {
    const nb = layers[r + 1].length;
    tree.fill(0, 0, nb + 1);
    let seen = 0;
    for (const a of layers[r]) {
      const d = down[a];
      // an edge crosses the earlier-inserted edges that end further right; a's own edges never cross each other
      for (let k = 0; k < d.length; k++) {
        let s = 0;
        for (let i = pos[d[k]] + 1; i > 0; i -= i & -i) s += tree[i];
        total += seen - s;
      }
      for (let k = 0; k < d.length; k++) { for (let i = pos[d[k]] + 1; i <= nb; i += i & -i) tree[i]++; seen++; }
    }
  }
  return total;
}

/**
 * Sifting (Matuszewski, Schönfeld & Molitor 1999) on one list: each item in turn moves to the slot that minimises
 * Σ cost(earlier, later) over all pairs, others fixed; repeated until no item moves (at most `passes` rounds).
 * Moves are taken only on strict improvement, so the total never increases. `related(a, b)` false means
 * cost(a, b) = cost(b, a) = 0 (a shortcut only). Mutates and returns `list`.
 */
export function sift<T>(list: T[], cost: (a: T, b: T) => number, related: (a: T, b: T) => boolean = () => true, passes = 4, tick?: () => void): T[] {
  for (let pass = 0; pass < passes && list.length > 1; pass++) {
    tick?.();
    let moved = false;
    for (const it of [...list]) {
      const i0 = list.indexOf(it);
      // cur = cost of `it` placed right after list[k], relative to `it` placed first
      let cur = 0, best = 0, bestK = -1, curAt = 0;
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        if (o !== it && related(o, it)) {
          cur += cost(o, it) - cost(it, o);
          if (cur < best) { best = cur; bestK = k; }
        }
        if (k < i0) curAt = cur;
      }
      if (best >= curAt) continue;
      list.splice(i0, 1);
      list.splice(bestK < i0 ? bestK + 1 : bestK, 0, it);
      moved = true;
    }
    if (!moved) break;
  }
  return list;
}
