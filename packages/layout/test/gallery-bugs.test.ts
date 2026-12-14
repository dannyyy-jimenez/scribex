import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, print } from '@scribex/core';
import { layout, quality, readingHints } from '@scribex/layout';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.dgm`, import.meta.url), 'utf8');
const lay = (src: string) => layout(parse(src).doc);
const overlaps = (src: string) => {
  const q = quality(lay(src));
  return q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode;
};

describe('force layout past 10 nodes', () => {
  const calls = fixture('service-calls').replace('type: heatgraph', 'type: force');

  it('separates a 25-node call graph and cuts its crossings', () => {
    const q = quality(lay(calls));
    expect(q.nodes).toBe(25);
    expect(overlaps(calls)).toBe(0);
    expect(q.crossings).toBeLessThanOrEqual(12);
  });

  it('separates a connected 20-node subgraph', () => {
    const drop = new Set(['promo', 'fraud', 'shipping', 'notify', 'psp']);
    const src = calls.split('\n').filter(l => {
      const declared = /^(\w+):/.exec(l);
      if (declared && drop.has(declared[1])) return false;
      if (!l.includes('->')) return true;
      return ![...drop].some(id => l.split(/[\s,:-]+/).includes(id));
    }).join('\n');
    const q = quality(lay(src));
    expect(q.nodes).toBe(20);
    expect(q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode).toBe(0);
    expect(q.crossings).toBeLessThanOrEqual(8);
  });

  it('keeps the small docs example tight and suggests another layout only when the graph is large', () => {
    const docs = readFileSync(new URL('../../../docs/views/force.dgm', import.meta.url), 'utf8');
    const small = lay(docs);
    expect(quality(small).score).toBeGreaterThanOrEqual(98);
    expect(readingHints(parse(docs).doc, small).join('\n')).not.toMatch(/heatgraph/);
    const hint = readingHints(parse(calls).doc, lay(calls)).join('\n');
    expect(hint).toMatch(/heatgraph or a flowchart/);
    expect(hint).not.toMatch(/Label the outgoing paths/);
  });
});

describe('heatgraph color', () => {
  const src = (color?: string) => `type: heatgraph\n${color ? `color: ${color}\n` : ''}a -> b -> c\na -> c\n`;
  const heat = (color?: string) => Object.fromEntries(lay(src(color)).nodes.map(n => [n.id, n.heat]));

  it('defaults to total and can count incoming or outgoing edges only', () => {
    expect(heat()).toEqual({ a: 0.5, b: 0.5, c: 0.5 });
    expect(heat('total')).toEqual(heat());
    expect(heat('in')).toEqual({ a: 0, b: 0.5, c: 1 });
    expect(heat('out')).toEqual({ a: 1, b: 0.5, c: 0 });
    // a self-loop touches both ends, so total counts it twice and each side counts it once
    const loop = (color: string) => lay(`type: heatgraph\ncolor: ${color}\na -> a\nb -> a\n`).nodes.find(n => n.id === 'a')!;
    expect(loop('total').sub?.join(' ')).toBe('3');
    expect(loop('in').sub?.join(' ')).toBe('2');
    expect(loop('out').sub?.join(' ')).toBe('1');
  });
});

describe('reading hints', () => {
  const fork = 'check: Check? [diamond]\ncheck -> a: yes\ncheck -> b\n';

  it('asks for path labels on a flowchart or state machine only', () => {
    expect(readingHints(parse(fork).doc, lay(fork)).join('\n')).toMatch(/Label the outgoing paths at check/);
    const state = 'type: state\n' + fork;
    expect(readingHints(parse(state).doc, lay(state)).join('\n')).toMatch(/Label the outgoing paths/);
    const heat = fixture('service-calls');
    expect(readingHints(parse(heat).doc, lay(heat)).join('\n')).not.toMatch(/Label the outgoing paths/);
  });
});

describe('heatmap node count', () => {
  it('counts cells and not the row and column titles', () => {
    const scene = lay(fixture('heatmap'));
    const cells = scene.nodes.filter(n => n.cell);
    expect(cells.length).toBe(44);
    expect(scene.nodes.length).toBeGreaterThan(cells.length);
    expect(quality(scene).nodes).toBe(44);
  });
});

describe('diagram summary', () => {
  it('keeps a single labelled fork and summarises a lifecycle or a runbook', () => {
    const simple = lay('order_service -> retryQueue: timeout\norder_service -> done: paid');
    expect(simple.guide?.join(' ')).toContain('timeout → retry Queue');
    const ticket = lay(fixture('ticket')).guide!.join(' ');
    expect(ticket).toMatch(/Main path: New → Triaged → In progress/);
    expect(ticket).toMatch(/3 branches/);
    expect(ticket).toMatch(/3 loops/);
    expect(ticket).not.toMatch(/asks for info/);
    const runbook = lay(fixture('failover')).guide!.join(' ');
    expect(runbook).toMatch(/Main path:/);
    expect(runbook).toMatch(/Post-incident review/);
    expect(runbook).toMatch(/2 branches/);
    expect(runbook).toMatch(/1 loop/);
    expect(runbook).not.toMatch(/yes, flapping/);
  });
});

describe('sunburst', () => {
  it('pulls a shallower branch out to the same circle as the deepest one', () => {
    const src = fixture('sunburst').replace(
      '  checkout: Checkout [value=310]\n  charts: Charts [value=290]\n',
      '  group pay: Pay [compute] {\n    checkout: Checkout [value=310]\n    charts: Charts [value=290]\n  }\n',
    );
    const scene = lay(src);
    const sectors = scene.nodes.filter(n => n.mark?.sector).map(n => n.mark!.sector!);
    const leaves = scene.nodes.filter(n => n.mark?.sector && !n.mark.branch);
    const outer = leaves.map(n => n.mark!.sector![1]);
    expect(new Set(outer.map(v => v.toFixed(2)))).toEqual(new Set(['320.00']));
    expect(Math.max(...sectors.map(s => s[1]))).toBeCloseTo(320);
    const shallow = scene.nodes.find(n => n.id === 'feed')!.mark!.sector!;
    const deep = scene.nodes.find(n => n.id === 'checkout')!.mark!.sector!;
    expect(shallow[1] - shallow[0]).toBeGreaterThan(deep[1] - deep[0]);
  });

  it('runs a narrow wedge label along the radius instead of cutting it', () => {
    const scene = lay(fixture('sunburst'));
    for (const [id, text] of [['checkout', 'Checkout'], ['networking', 'Network'], ['storage_layer', 'Storage'], ['crash', 'Crash reports']] as const) {
      const n = scene.nodes.find(node => node.id === id)!;
      expect(n.lines.join(' '), id).toBe(text);
      expect(n.lines.join(' '), id).not.toMatch(/…/);
      expect(n.mark?.labelAngle, id).toEqual(expect.any(Number));
    }
  });
});

describe('soft edges', () => {
  it('draws a soft edge without moving the layered graph', () => {
    const org = fixture('org-chart');
    const lines = ['pm_growth -.-> sq_growth', 'pm_core -.-> sq_editor', 'pm_platform -.-> sq_api', 'pm_growth -.-> sq_mobile'];
    const place = (src: string) => lay(src).nodes.map(n => `${n.id}:${n.y}`).join(',');
    expect(place(org + lines.map(l => l + ' [soft]').join('\n') + '\n')).toBe(place(org));
    expect(place(org + lines.join('\n') + '\n')).not.toBe(place(org));
    for (const mark of ['[soft]', '[constraint=false]']) {
      const scene = lay(`a -> b -> c\na -.-> c ${mark}\n`);
      const edge = scene.edges.find(e => e.from === 'a' && e.to === 'c')!;
      expect(edge.line).toBe('dashed');
      expect(edge.points.length).toBeGreaterThanOrEqual(4);
      expect(place(`a -> b -> c\na -.-> c ${mark}\n`)).toBe(place('a -> b -> c\n'));
    }
  });
});

describe('group channel gap', () => {
  const gap = (src: string, node: string, group: string) => {
    const scene = lay(src);
    const n = scene.nodes.find(item => item.id === node)!;
    const g = scene.groups.find(item => item.id === group)!;
    return g.y - (n.y + n.h);
  };

  it('does not stack header padding once for every sibling group', () => {
    const org = fixture('org-chart');
    expect(gap(org, 'em_app', 'squads_app')).toBeGreaterThan(16);
    expect(gap(org, 'em_app', 'squads_app')).toBeLessThan(72);
    const many = `a: Manager
group g1: One {
  b: B
}
group g2: Two {
  c: C
}
group g3: Three {
  d: D
}
group g4: Four {
  e: E
}
a -> b
a -> c
a -> d
a -> e
`;
    const one = `a: Manager
group g1: One {
  b: B
}
a -> b
`;
    expect(Math.abs(gap(many, 'a', 'g1') - gap(one, 'a', 'g1'))).toBeLessThan(8);
  });
});

const shown = (lines: string[]) => lines.map((line, i) => i < lines.length - 1 ? line.replace(/-$/, '') : line).join('');

describe('pack labels', () => {
  it('keeps the top group caption and fits leaf names to the circle', () => {
    const scene = lay(fixture('warehouse'));
    for (const id of ['group:product', 'group:sales', 'group:ops', 'group:finance']) {
      expect(scene.nodes.find(n => n.id === id)!.lines.join(' '), id).toMatch(/^(Product|Sales|Ops|Finance)$/);
    }
    const finance = scene.nodes.find(n => n.id === 'group:finance')!;
    const labelY = finance.y + finance.mark!.label![1];
    const childTop = Math.min(...['ledger', 'invoices', 'payouts'].map(id => scene.nodes.find(n => n.id === id)!.y));
    expect(labelY).toBeGreaterThan(finance.y + 8);
    expect(labelY + 10).toBeLessThan(childTop);
    for (const [id, text] of [['payouts', 'Payouts'], ['invoices', 'Invoices'], ['quotes', 'Quotes'], ['shipments', 'Shipping'], ['tickets', 'Tickets']] as const) {
      const lines = scene.nodes.find(n => n.id === id)!.lines;
      expect(shown(lines), id).toBe(text);
      expect(lines.join(' '), id).not.toMatch(/…/);
    }
    expect(scene.nodes.find(n => n.id === 'summary:top')).toBeUndefined();
  });

  it('names a group that cannot be labelled in the footer', () => {
    const scene = lay(`type: pack
group big: Warehouse [compute] {
  events: Events [value=8000]
}
group people: People [external] {
  a: Ann [value=1]
  b: Bo [value=1]
}
`);
    expect(scene.nodes.find(n => n.id === 'group:people')!.lines).toEqual([]);
    expect(scene.nodes.find(n => n.id === 'group:big')!.lines).toEqual(['Warehouse']);
    const footer = scene.nodes.find(n => n.id === 'summary:top')!.lines;
    expect(footer[0]).toBe('Too small to label (3 of 5)');
    expect(footer).toContain('People · 2');
    expect(footer).toContain('Ann · 1');
    expect(footer).toContain('Bo · 1');
  });
});

describe('force edges', () => {
  it('does not draw the sdk–core link through ui', () => {
    const scene = lay(fixture('monorepo'));
    const q = quality(scene);
    expect(q.edgeThroughNode).toBe(0);
    expect(q.nodeOverlaps).toBe(0);
    expect(q.score).toBeGreaterThanOrEqual(88);
  });
});

describe('sequence node count', () => {
  it('counts participants and not notes', () => {
    const scene = lay('type: sequence\nuser: User\napi: API\nnote n right of api: kept beside the call\nuser -> api: call\n');
    expect(scene.nodes.filter(n => n.shape === 'note')).toHaveLength(1);
    expect(quality(scene).nodes).toBe(2);
  });
});

describe('soft edge syntax', () => {
  it('round-trips [soft] and [constraint=false]', () => {
    const src = 'a -> b [soft]\nc -> d [constraint=false]\n';
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect(print(doc)).toContain('[soft]');
    expect(print(doc)).toContain('constraint=false');
    const warned = parse('type: heatgraph\ncolor: sideways\na -> b\n');
    expect(warned.diagnostics.some(d => d.severity === 'warning' && /color/.test(d.message))).toBe(true);
  });
});
