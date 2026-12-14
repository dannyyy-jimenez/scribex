/**
 * Network simplex layering (Gansner, Koutsofios, North, Vo 1993): ranks minimising Σ weight·length subject to
 * rank[dst] - rank[src] ≥ minlen, for a DAG. Fewer long edges means fewer dummies and fewer crossings.
 * Runs per connected component; `rank` holds a feasible initial ranking (e.g. longest path) and is updated in place.
 */
export function networkSimplex(n: number, src: Int32Array, dst: Int32Array, minlen: Int32Array, weight: Float64Array, rank: Int32Array, maxIter = 10_000, tick?: () => void): void {
  const m = src.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < m; e++) { adj[src[e]].push(e); adj[dst[e]].push(e); }
  const comp = new Int32Array(n).fill(-1);
  let nc = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    const st = [s]; comp[s] = nc;
    while (st.length) { const v = st.pop()!; for (const e of adj[v]) { const w = src[e] === v ? dst[e] : src[e]; if (comp[w] < 0) { comp[w] = nc; st.push(w); } } }
    nc++;
  }
  const members: number[][] = Array.from({ length: nc }, () => []);
  for (let v = 0; v < n; v++) members[comp[v]].push(v);

  const slack = (e: number) => rank[dst[e]] - rank[src[e]] - minlen[e];
  const inTree = new Uint8Array(n);
  const treeEdge = new Uint8Array(m);
  const parentEdge = new Int32Array(n).fill(-1), parent = new Int32Array(n).fill(-1);
  const low = new Int32Array(n), lim = new Int32Array(n);
  const cut = new Float64Array(m);
  const tadj: number[][] = Array.from({ length: n }, () => []);

  for (const mem of members) {
    if (mem.length < 2) continue;
    // ---- feasible tight spanning tree ----
    const root = mem[0];
    inTree[root] = 1;
    let size = 1;
    const treeNodes = [root];
    const grow = () => {
      // DFS along tight edges from every tree node
      const st = [...treeNodes];
      while (st.length) {
        const v = st.pop()!;
        for (const e of adj[v]) {
          const w = src[e] === v ? dst[e] : src[e];
          if (!inTree[w] && slack(e) === 0) { inTree[w] = 1; treeEdge[e] = 1; tadj[v].push(e); tadj[w].push(e); treeNodes.push(w); st.push(w); size++; }
        }
      }
    };
    grow();
    while (size < mem.length) {
      let best = -1, bs = Infinity;
      for (const v of treeNodes) for (const e of adj[v]) {
        const w = src[e] === v ? dst[e] : src[e];
        if (inTree[w]) continue;
        const s = slack(e);
        if (s < bs) { bs = s; best = e; }
      }
      if (best < 0) break;
      const delta = inTree[src[best]] ? bs : -bs;
      for (const v of treeNodes) rank[v] += delta;
      grow();
    }
    // ---- low/lim, cut values ----
    // DFS numbering of a subtree: lim = postorder number, low = smallest lim below; order[lim - 1] = node.
    // Renumbering the subtree under `start` keeps its range [low(start), lim(start)], so it can be redone locally.
    const order = new Int32Array(mem.length);
    const sv = new Int32Array(mem.length), si = new Int32Array(mem.length), sl = new Int32Array(mem.length);
    const dfsRange = (start: number, pe: number, first: number) => {
      let next = first, sp = 1;
      parentEdge[start] = pe; parent[start] = pe < 0 ? -1 : src[pe] === start ? dst[pe] : src[pe];
      sv[0] = start; si[0] = 0; sl[0] = next;
      while (sp) {
        const v = sv[sp - 1], list = tadj[v];
        if (si[sp - 1] < list.length) {
          const e = list[si[sp - 1]++];
          if (e === parentEdge[v]) continue;
          const w = src[e] === v ? dst[e] : src[e];
          parent[w] = v; parentEdge[w] = e;
          sv[sp] = w; si[sp] = 0; sl[sp] = next; sp++;
        } else {
          low[v] = sl[sp - 1]; lim[v] = next; order[next - 1] = v; next++;
          sp--;
        }
      }
    };
    const calcCut = (child: number) => {
      const te = parentEdge[child];
      const childIsTail = src[te] === child;
      let cv = weight[te];
      for (const e of adj[child]) {
        if (e === te) continue;
        const isOut = src[e] === child;
        // a parallel non-tree edge to the parent crosses the same cut, so it counts like any other
        const pointsToHead = isOut === childIsTail;
        cv += pointsToHead ? weight[e] : -weight[e];
        if (treeEdge[e]) cv += pointsToHead ? -cut[e] : cut[e];
      }
      return cv;
    };
    dfsRange(root, -1, 1);
    for (let i = 0; i < mem.length; i++) { const v = order[i]; if (v !== root) cut[parentEdge[v]] = calcCut(v); }
    // walk up from v until w is below it, adjusting cut values of the tree path (Graphviz treeupdate)
    const treeUpdate = (v0: number, w: number, cv: number, dir: boolean) => {
      let v = v0;
      while (!(low[v] <= lim[w] && lim[w] <= lim[v])) {
        const te = parentEdge[v];
        const d = v === src[te] ? dir : !dir;
        cut[te] += d ? cv : -cv;
        v = parent[v];
      }
      return v;
    };
    let it = 0, scan = 0;
    const M = mem.length;
    for (; it < maxIter; it++) {
      tick?.();
      // leaving edge: next tree edge with negative cut value, cyclic scan (Graphviz-style)
      let leave = -1;
      for (let k = 0; k < M; k++) {
        const v = order[(scan + k) % M];
        if (v !== root && cut[parentEdge[v]] < 0) { leave = parentEdge[v]; scan = (scan + k) % M; break; }
      }
      if (leave < 0) break;
      // the subtree cut off by `leave`, and the entering edge: the tightest edge crossing back into it
      const c = lim[src[leave]] < lim[dst[leave]] ? src[leave] : dst[leave];
      const tailChild = c === src[leave];
      const lo = low[c], hi = lim[c];
      let enter = -1, es = Infinity;
      for (let i = lo - 1; i < hi; i++) {
        const u = order[i];
        for (const e of adj[u]) {
          if (treeEdge[e]) continue;
          // tail child: edges entering the subtree (dst inside); head child: edges leaving it (src inside)
          if (tailChild ? dst[e] !== u : src[e] !== u) continue;
          const o = tailChild ? src[e] : dst[e];
          if (lim[o] >= lo && lim[o] <= hi) continue;
          const sl2 = slack(e);
          if (sl2 < es) { es = sl2; enter = e; }
        }
      }
      if (enter < 0) break;
      // make `enter` tight by shifting the cut-off subtree
      if (es !== 0) { const d = tailChild ? -es : es; for (let i = lo - 1; i < hi; i++) rank[order[i]] += d; }
      const cv = cut[leave];
      const lca = treeUpdate(src[enter], dst[enter], cv, true);
      treeUpdate(dst[enter], src[enter], cv, false);
      cut[enter] = -cv; cut[leave] = 0;
      treeEdge[leave] = 0;
      const a = src[leave], b = dst[leave];
      tadj[a].splice(tadj[a].indexOf(leave), 1); tadj[b].splice(tadj[b].indexOf(leave), 1);
      treeEdge[enter] = 1; tadj[src[enter]].push(enter); tadj[dst[enter]].push(enter);
      dfsRange(lca, parentEdge[lca], low[lca]);
    }
    for (const v of mem) { tadj[v].length = 0; inTree[v] = 0; }
  }
}
