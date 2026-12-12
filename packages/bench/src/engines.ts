import type { Doc } from '@scribex/core';
import { layout, nodeSize, textWidth, wrap, type Scene, type SceneEdge } from '@scribex/layout';
import dagre from '@dagrejs/dagre';
import ELK from 'elkjs/lib/elk.bundled.js';

/** Inputs every engine gets: identical node and label sizes from our measurement. */
function sizes(doc: Doc) {
  const nodes = [...doc.nodes.values()].map(n => ({ n, ...nodeSize(n, 176) }));
  const edges = [...doc.edges.values()].filter(e => doc.nodes.has(e.from) && doc.nodes.has(e.to)).map(e => {
    if (!e.label) return { e, lw: 0, lh: 0 };
    const lines = wrap(e.label, 140, 12);
    return { e, lw: Math.ceil(Math.max(...lines.map(l => textWidth(l, 12))) + 12), lh: lines.length * 16 + 6 };
  });
  return { nodes, edges };
}
const dirOf = (doc: Doc) => (doc.meta.direction as string) || 'down';

export interface Engine { name: string; run(doc: Doc): Promise<Scene> | Scene }

export const dgm: Engine = { name: 'dgm', run: doc => layout(doc) };

export const dagreEngine: Engine = {
  name: 'dagre',
  run(doc) {
    const { nodes, edges } = sizes(doc);
    const g = new dagre.graphlib.Graph({ multigraph: true });
    const rankdir = { down: 'TB', right: 'LR', up: 'BT', left: 'RL' }[dirOf(doc)];
    g.setGraph({ rankdir, nodesep: 40, ranksep: 56, edgesep: 16, marginx: 24, marginy: 24 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const { n, w, h } of nodes) g.setNode(n.id, { width: w, height: h });
    for (const { e, lw, lh } of edges) g.setEdge(e.from, e.to, lw ? { width: lw, height: lh, labelpos: 'c' } : {}, e.id);
    dagre.layout(g);
    const gr = g.graph();
    const sceneEdges: SceneEdge[] = edges.map(({ e, lw, lh }) => {
      const d = g.edge(e.from, e.to, e.id);
      const se: SceneEdge = { id: e.id, from: e.from, to: e.to, points: d.points.flatMap((p: any) => [p.x, p.y]), line: e.line, arrow: e.arrow };
      if (lw) se.label = { x: d.x - lw / 2, y: d.y - lh / 2, w: lw, h: lh, lines: [] };
      return se;
    });
    return {
      width: gr.width ?? 0, height: gr.height ?? 0, direction: dirOf(doc) as any, groups: [], stats: { ms: 0, crossings: 0 },
      nodes: nodes.map(({ n, w, h, lines }) => { const p = g.node(n.id); return { id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h, shape: n.shape, lines }; }),
      edges: sceneEdges,
    };
  },
};

const elk = new ELK();
function elkEngine(name: string, extra: Record<string, string>): Engine {
  return {
    name,
    async run(doc) {
      const { nodes, edges } = sizes(doc);
      const direction = { down: 'DOWN', right: 'RIGHT', up: 'UP', left: 'LEFT' }[dirOf(doc)]!;
      const res = await elk.layout({
        id: 'root',
        layoutOptions: {
          'elk.algorithm': 'layered', 'elk.direction': direction, 'elk.edgeRouting': 'ORTHOGONAL',
          'elk.spacing.nodeNode': '40', 'elk.layered.spacing.nodeNodeBetweenLayers': '56', 'elk.spacing.edgeEdge': '16',
          'elk.padding': '[top=24,left=24,bottom=24,right=24]', 'elk.edgeLabels.inline': 'true', ...extra,
        },
        children: nodes.map(({ n, w, h }) => ({ id: n.id, width: w, height: h })),
        edges: edges.map(({ e, lw, lh }) => ({ id: e.id, sources: [e.from], targets: [e.to], ...(lw ? { labels: [{ text: e.label!, width: lw, height: lh }] } : {}) })),
      } as any);
      const pos = new Map((res.children ?? []).map((c: any) => [c.id, c]));
      return {
        width: res.width ?? 0, height: res.height ?? 0, direction: dirOf(doc) as any, groups: [], stats: { ms: 0, crossings: 0 },
        nodes: nodes.map(({ n, w, h, lines }) => { const c: any = pos.get(n.id); return { id: n.id, x: c.x, y: c.y, w, h, shape: n.shape, lines }; }),
        edges: (res.edges ?? []).map((re: any, i: number) => {
          const { e, lw, lh } = edges[i];
          const pts: number[] = [];
          for (const s of re.sections ?? []) {
            pts.push(s.startPoint.x, s.startPoint.y);
            for (const b of s.bendPoints ?? []) pts.push(b.x, b.y);
            pts.push(s.endPoint.x, s.endPoint.y);
          }
          const se: SceneEdge = { id: e.id, from: e.from, to: e.to, points: pts, line: e.line, arrow: e.arrow };
          const l = re.labels?.[0];
          if (lw && l) se.label = { x: l.x, y: l.y, w: lw, h: lh, lines: [] };
          return se;
        }),
      };
    },
  };
}
export const elkDefault = elkEngine('elk', {});
export const elkTuned = elkEngine('elk-tuned', {
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.crossingMinimization.thoroughness': '30',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
});
