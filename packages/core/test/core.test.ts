import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  HLC, apply, clone, commit, diff, diffText, emptyDoc, frames, neighborhood, outline, parse, parseOps, patchText,
  print, printPatch, replay, versionOf, type Doc, type Op, type Commit,
} from '@scribex/core';

describe('parse', () => {
  it('handles the DSL and common mermaid syntax', () => {
    const { doc, diagnostics } = parse(`
      flowchart LR
      web: Web App [round]
      Web App -> api: HTTPS      # resolves label to existing id
      api -> db, cache
      A[Start] --> B{Ok?} -->|yes| C((Done))
      x -.-> y
      p <-> q
      m == n
    `);
    expect(diagnostics).toEqual([]);
    expect(doc.meta.direction).toBe('right');
    expect(doc.edges.get('web->api')?.label).toBe('HTTPS');
    expect(doc.nodes.has('web_app')).toBe(false);
    expect(doc.nodes.get('B')?.shape).toBe('diamond');
    expect(doc.edges.get('B->C')?.label).toBe('yes');
    expect(doc.edges.get('x->y')?.line).toBe('dashed');
    expect(doc.edges.get('p->q')?.arrow).toBe('both');
  });

  it('gives actionable errors with suggestions', () => {
    const { diagnostics } = parse('db: Postgres [cylindr]\na ->\ndirection: sideways');
    expect(diagnostics.map(d => d.line)).toEqual([1, 2, 3]);
    expect(diagnostics[0].hint).toContain("'cylinder'");
  });

  it('numbers duplicate edges and keeps colons in labels', () => {
    const { doc } = parse('a -> b: x: y\na -> b');
    expect([...doc.edges.keys()]).toEqual(['a->b', 'a->b#2']);
    expect(doc.edges.get('a->b')?.label).toBe('x: y');
  });

  it('groups nest, and references never move existing nodes', () => {
    const { doc } = parse('db\ngroup be: Backend {\n  api\n  group data {\n    store\n  }\n  api -> db\n}');
    expect(doc.nodes.get('api')?.group).toBe('be');
    expect(doc.nodes.get('store')?.group).toBe('data');
    expect(doc.groups.get('data')?.parent).toBe('be');
    expect(doc.nodes.get('db')?.group).toBeUndefined();
  });
});

describe('roles', () => {
  it('parses role words (space or comma separated), aliases and role=, and round-trips', () => {
    const { doc, diagnostics } = parse(`
      api: API | REST + webhooks [api]
      w: Worker [round compute]
      db: Postgres [cylinder]
      q: Queue [role=orchestration, dashed]
      group data: Data [storage] {
        db
      }
      api -> w [error]
    `);
    expect(diagnostics).toEqual([]);
    expect(doc.nodes.get('api')!.style?.role).toBe('api');
    expect(doc.nodes.get('api')!.label).toBe('API | REST + webhooks');
    expect(doc.nodes.get('w')!).toMatchObject({ shape: 'round', style: { role: 'compute' } });
    expect(doc.nodes.get('q')!.style?.role).toBe('infra');
    expect(doc.groups.get('data')!.style?.role).toBe('storage');
    expect(doc.edges.get('api->w')!.style?.role).toBe('error');
    expect(parse(print(doc)).doc).toEqual(doc);
  });
});

describe('patch', () => {
  const base = parse('api: API\ndb: Postgres [db]\napi -> db: reads\nlegacy -> api').doc;

  it('applies a text patch and guards on base version', () => {
    const v = versionOf(base);
    const r = patchText(base, `@base ${v}\n+ cache [db]\n+ api -> cache\n~ db: Postgres 16\n- legacy\n~ api -> db:`);
    expect(r.ok).toBe(true);
    expect(r.doc.nodes.has('legacy')).toBe(false);
    expect(r.doc.edges.has('legacy->api')).toBe(false);
    expect(r.doc.nodes.get('db')).toMatchObject({ label: 'Postgres 16', shape: 'cylinder' });
    expect(r.doc.edges.get('api->db')?.label).toBeUndefined();
    expect(base.nodes.has('legacy')).toBe(true); // base untouched
    const stale = patchText(base, `@base deadbeef\n+ x`);
    expect(stale.ok).toBe(false);
    expect(stale.conflict?.actual).toBe(v);
  });

  it('diffText is tiny compared to the document', () => {
    const big = parse(Array.from({ length: 200 }, (_, i) => `n${i}: Service ${i}\nn${i} -> n${(i * 7 + 1) % 200}`).join('\n')).doc;
    const edited = clone(big);
    edited.nodes.get('n42')!.label = 'Payments';
    const d = diffText(big, edited);
    expect(d.split('\n').filter(Boolean)).toHaveLength(2); // @base + one line
    expect(d.length * 50).toBeLessThan(print(big).length);
  });
});

// ---------- property tests ----------
const id = fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'end', 'api', 'title', 'x-1', 'n.2');
const label = fc.oneof(fc.constantFrom('Hello', 'API Gateway', 'a: b', 'x -> y', '# hash', 'quote " here', 'end]', '', '{', 'a // b', 'x;', 'back\\slash', 'line\nbreak'), fc.string({ maxLength: 12 }));
const shape = fc.constantFrom('box', 'round', 'pill', 'cylinder', 'diamond', 'circle', 'hexagon', 'note', 'text' as const);
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ op: fc.constant('put_node' as const), id, label: fc.option(label, { nil: undefined }), shape: fc.option(shape, { nil: undefined }) }),
  fc.record({ op: fc.constant('del_node' as const), id }),
  fc.record({ op: fc.constant('put_edge' as const), from: id, to: id, label: fc.option(label, { nil: undefined }), line: fc.constantFrom('solid', 'dashed', 'thick' as const), arrow: fc.constantFrom('end', 'both', 'none' as const) })
    .map(o => ({ ...o, id: `${o.from}->${o.to}` })),
  fc.record({ op: fc.constant('set_meta' as const), key: fc.constant('title'), value: fc.option(label, { nil: null }) }),
  fc.record({ op: fc.constant('set_meta' as const), key: fc.constant('direction'), value: fc.option(fc.constantFrom('down', 'right', 'up', 'left'), { nil: null }) }),
  fc.record({ op: fc.constant('put_group' as const), id: fc.constantFrom('g1', 'g2'), label: fc.option(label, { nil: undefined }) }),
  fc.record({ op: fc.constant('put_node' as const), id, group: fc.constantFrom('g1', 'g2') }),
  fc.record({ op: fc.constant('put_node' as const), id, style: fc.record({ role: fc.constantFrom('external', 'infra', 'compute', 'storage', 'api', 'error') }) }),
) as fc.Arbitrary<Op>;
const docArb = fc.array(opArb, { maxLength: 30 }).map(ops => { const d = emptyDoc(); apply(d, ops); return d; });
const same = (a: Doc, b: Doc) => diff(a, b).length === 0;

describe('properties', () => {
  it('parse(print(doc)) == doc', () => {
    fc.assert(fc.property(docArb, d => {
      const r = parse(print(d));
      expect(r.diagnostics.filter(x => x.severity === 'error')).toEqual([]);
      expect(print(r.doc)).toBe(print(d));
    }), { numRuns: 400 });
  });

  it('patches keep the label of a node whose id is a keyword (end, group, subgraph)', () => {
    for (const id of ['end', 'group', 'subgraph']) {
      const node = { id, label: 'line\nbreak', shape: 'box' as const };
      const a = { ...emptyDoc(), nodes: new Map([[id, node]]) };
      const b = { ...emptyDoc(), nodes: new Map([[id, { ...node, group: 'g1', style: { role: 'api' } }]]), groups: new Map([['g1', { id: 'g1', label: 'g1' }]]) };
      const r = patchText(a, diffText(a, b));
      expect(r.ok).toBe(true);
      expect(same(r.doc, b)).toBe(true);
    }
  });

  it('patch(a, diff(a, b)) == b, via ops and via text', () => {
    fc.assert(fc.property(docArb, docArb, (a, b) => {
      const viaOps = clone(a);
      apply(viaOps, diff(a, b));
      expect(same(viaOps, b)).toBe(true);
      const viaText = patchText(a, diffText(a, b));
      expect(viaText.ok).toBe(true);
      expect(same(viaText.doc, b)).toBe(true);
    }), { numRuns: 400 });
  });

  it('replay is deterministic regardless of storage order', () => {
    fc.assert(fc.property(fc.array(fc.array(opArb, { maxLength: 5 }), { maxLength: 15 }), fc.integer(), (batches, seed) => {
      let t = 1_700_000_000_000;
      const clock = new HLC('agent', () => (t += seed % 3));
      let doc = emptyDoc();
      const log: Commit[] = [];
      for (const ops of batches) { const r = commit(doc, ops, clock); doc = r.doc; log.push(r.commit); }
      const shuffled = [...log].sort((x, y) => ((x.key.charCodeAt(12) * 31 + seed) % 7) - ((y.key.charCodeAt(12) * 31 + seed) % 7));
      expect(print(replay(shuffled))).toBe(print(doc));
      const keys = log.map(c => c.key);
      expect([...keys].sort()).toEqual(keys); // HLC keys sort in commit order
      if (log.length) expect(versionOf(replay(log, { until: log[log.length - 1].key }))).toBe(log[log.length - 1].version);
      expect([...frames(log)].length).toBe(log.length);
    }), { numRuns: 200 });
  });
});

describe('agent queries', () => {
  it('outline and neighborhood are compact', () => {
    const { doc } = parse('a -> b -> c -> d\nb -> e');
    expect(outline(doc)).toContain('b in:1 out:2');
    const n = neighborhood(doc, ['b'], 1);
    expect(n).toContain('a -> b');
    expect(n).not.toContain('d');
  });
});

describe('notes, frames and highlight', () => {
  const src = [
    'type: sequence', 'a: A', 'b: B',
    'a -> b: ping', 'a -> b: ping again', 'note right of b: slow',
    'loop retry: every 5s {', '  b -.-> a: pong [highlight]', '  opt o: cached {', '    a -> a: hit', '  }', '}',
    'alt ok: fine {', '  a -> b: go', '} else bad: broken {', '  b -.-> a: fail [error]', '}',
  ].join('\n');

  it('parses frames, notes and highlight without diagnostics and round-trips', () => {
    const r = parse(src);
    expect(r.diagnostics).toEqual([]);
    const d = r.doc;
    expect(d.groups.get('retry')!.style?.frame).toBe('loop');
    expect(d.groups.get('o')!.parent).toBe('retry');
    expect(d.groups.get('bad')!.style?.frame).toBe('else');
    expect(d.groups.get('bad')!.parent).toBe('ok');
    expect(d.edges.get('b->a')!.style).toMatchObject({ in: 'retry', highlight: 'true' });
    const note = [...d.nodes.values()].find(n => n.shape === 'note')!;
    expect(note.style).toMatchObject({ pin: 'b', side: 'right', after: 'a->b#2' });
    expect(print(parse(print(d)).doc)).toBe(print(d));
  });

  it('addresses parallel edges by #n in patches', () => {
    const d = parse(src).doc;
    const r = patchText(d, '~ a -> b#2: ping twice');
    expect(r.ok).toBe(true);
    expect(r.doc.edges.get('a->b#2')!.label).toBe('ping twice');
    expect(r.doc.edges.get('a->b')!.label).toBe('ping');
    expect(patchText(d, printPatch(diff(d, r.doc))).doc.edges.get('a->b#2')!.label).toBe('ping twice');
  });

  it('clears flags with -flag, and diffs print that form', () => {
    const d = parse('api: API [api, highlight]\ngroup g: G [highlight] {\n  db: DB [db]\n}\napi -> db [highlight]\n').doc;
    const r = patchText(d, '~ api [-highlight]\n~ api -> db [-highlight]\ngroup g: G [-highlight]');
    expect(r.ok).toBe(true);
    expect(r.doc.nodes.get('api')!.style).toEqual({ role: 'api' });
    expect(r.doc.edges.get('api->db')!.style).toBeUndefined();
    const p = printPatch(diff(d, r.doc));
    expect(p).toContain('[-highlight]');
    expect(print(patchText(d, p).doc)).toBe(print(r.doc));
  });

  it('prints sequence flows with frame and note sugar, exactly (property)', () => {
    type Item = { t: 'msg'; a: number; b: number; reply: boolean } | { t: 'note'; a: number; b: number; side: number }
      | { t: 'frame'; kind: number; body: Item[]; sections: Item[][] };
    const item: fc.Memo<Item> = fc.memo(n => n <= 1
      ? fc.oneof(
        fc.record({ t: fc.constant('msg' as const), a: fc.nat(3), b: fc.nat(3), reply: fc.boolean() }),
        fc.record({ t: fc.constant('note' as const), a: fc.nat(3), b: fc.nat(3), side: fc.nat(3) }))
      : fc.oneof(
        { arbitrary: item(1), weight: 3 },
        { arbitrary: fc.record({ t: fc.constant('frame' as const), kind: fc.nat(5), body: fc.array(item(n - 1), { minLength: 1, maxLength: 3 }),
          sections: fc.array(fc.array(item(n - 1), { minLength: 1, maxLength: 3 }), { maxLength: 2 }) }), weight: 1 }));
    const KINDS = ['loop', 'alt', 'opt', 'par', 'critical', 'break'];
    const SIDES = ['over', 'left of', 'right of', 'on'];
    fc.assert(fc.property(fc.array(item(3), { minLength: 1, maxLength: 8 }), fc.boolean(), (items, ids) => {
      const lines = ['type: sequence', 'p0: P0', 'p1: P1', 'p2: P2', 'p3: P3'];
      let k = 0;
      const emit = (xs: Item[], ind: string) => {
        for (const x of xs) {
          if (x.t === 'msg') lines.push(`${ind}p${x.a} ${x.reply ? '-.->' : '->'} p${x.b}: m${k++}`);
          else if (x.t === 'note') lines.push(`${ind}note ${SIDES[x.side]} p${x.a}${x.side === 0 ? `, p${x.b}` : ''}: n${k++}`);
          else {
            const kind = KINDS[x.kind], sec = kind === 'par' ? 'and' : 'else';
            lines.push(`${ind}${kind} ${ids ? `f${k++}: ` : ''}cond ${k++} {`);
            // every block carries a message: a block with only notes has nothing to anchor it, and prints as attributes
            lines.push(`${ind}  p0 -> p1: m${k++}`);
            emit(x.body, ind + '  ');
            for (const s of x.sections) { lines.push(`${ind}} ${sec} ${ids ? `s${k++}: ` : ''}other ${k++} {`, `${ind}  p1 -> p2: m${k++}`); emit(s, ind + '  '); }
            lines.push(`${ind}}`);
          }
        }
      };
      emit(items, '');
      const r = parse(lines.join('\n'));
      expect(r.diagnostics).toEqual([]);
      const once = print(r.doc), again = parse(once);
      expect(again.diagnostics).toEqual([]);
      expect(diff(r.doc, again.doc)).toEqual([]);
      expect(print(again.doc)).toBe(once);
      expect(once).not.toContain('frame=');
      expect(once).not.toContain('pin=');
    }), { numRuns: 300 });
  });

  it('prints flowchart notes as note lines, keeping ids the parser would not generate', () => {
    const src = 'a: A\nb: B\na -> b\nnote on a: first\nnote keep on a, b: second\nnote below b: third\n';
    const d = parse(src).doc;
    const out = print(d);
    expect(out).toContain('note on a: first');
    expect(out).toContain('note keep on a, b: second');
    expect(out).toContain('note below b: third');
    expect(diff(d, parse(out).doc)).toEqual([]);
  });
});
