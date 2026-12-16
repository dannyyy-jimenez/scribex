import { expect, it } from 'vitest';
import { neighborhood, outline, parse, print, versionOf } from '@scribex/core';
import { queryDiagram, readDiagram } from '../src/read.ts';
import { TOOLS } from '../src/tools.ts';

it('reads outline by default, or full source and neighborhoods on request', () => {
  const doc = parse('a -> b\nb -> c\nc -> d').doc;
  expect(readDiagram(doc)).toEqual({ version: versionOf(doc), outline: outline(doc) });
  expect(readDiagram(doc, 'full')).toEqual({ version: versionOf(doc), source: print(doc) });
  expect(readDiagram(doc, 'neighborhood', ['b'])).toEqual({ version: versionOf(doc), source: neighborhood(doc, ['b'], 1) });
  expect(TOOLS.find(t => t.name === 'diagram_read')!.inputSchema.properties.view.enum).toEqual(['outline', 'full', 'neighborhood']);
});

it('advertises the engine tools and the intent planner', () => {
  expect(TOOLS.map(t => t.name).sort()).toEqual(
    ['diagram_at', 'diagram_check', 'diagram_create', 'diagram_history', 'diagram_patch', 'diagram_plan', 'diagram_query', 'diagram_read', 'diagram_share']);
});

it('answers structural queries with a version and validates arguments', () => {
  const doc = parse('web -> gw\ngw -> orders\norders -> db').doc;
  expect(queryDiagram(doc, { op: 'impact', nodes: ['db'] })).toMatch(/^version: \S+\nimpact db: 3 nodes, up to 3 hops upstream\n1: orders\n2: gw\n3: web\n$/);
  expect(queryDiagram(doc, { op: 'path', from: 'web', to: 'db', avoid: 'gw' })).toMatch(/path web to db avoiding gw: none/);
  expect(() => queryDiagram(doc, { op: 'drop' })).toThrow(/op must be/);
  expect(() => queryDiagram(doc, { op: 'impact', nodes: [1] })).toThrow(/list of ids/);
  expect(() => queryDiagram(doc, { op: 'impact', nodes: ['zz'] })).toThrow(/Unknown node/);
  const batch = queryDiagram(doc, { queries: [{ op: 'impact', nodes: ['db'] }, { op: 'path', from: ['web'], to: ['db'], avoid: ['gw'] }, { op: 'impact', nodes: ['zz'] }, { op: 'cycles' }] });
  expect(batch).toMatch(/^version: \S+\n## 1\. impact db\nimpact db: 3 nodes/);
  expect(batch).toContain('## 2. path web -> db avoid gw\npath web to db avoiding gw: none');
  expect(batch).toContain('## 3. impact zz\nerror: Unknown node');
  expect(batch).toContain('## 4. cycles\ncycles: none');
  expect(batch.match(/version:/g)).toHaveLength(1);
  expect(() => queryDiagram(doc, { queries: [] })).toThrow(/1 to 20/);
  expect(() => queryDiagram(doc, { queries: Array(21).fill({ op: 'cycles' }) })).toThrow(/1 to 20/);
  expect(queryDiagram(doc, { queries: [{ queries: [] }] })).toContain('error: a batched question');
  const tool = TOOLS.find(t => t.name === 'diagram_query')!;
  expect(tool.inputSchema.required).toEqual(['id']);
  expect(tool.inputSchema.properties.op.enum).toEqual(['impact', 'depends', 'path', 'between', 'cycles']);
});
