import { describe, expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { diagnose, layout, readingHints } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

describe('empty force canvas (B-76)', () => {
  it('renders a finite SVG, the same size as an empty state diagram', () => {
    const force = layout(parse('type: force\n').doc);
    const state = layout(parse('type: state\n').doc);
    expect(force.width).toBe(state.width);
    expect(force.height).toBe(state.height);
    expect(force.width).toBe(64);
    expect(force.height).toBe(64);
    const svg = renderSvg(force);
    expect(svg).toContain('width="64"');
    expect(svg).toContain('height="64"');
    expect(svg).toContain('viewBox="0 0 64 64"');
    expect(svg).not.toMatch(/Infinity|NaN/);
    const titled = renderSvg(layout(parse('type: force\ntitle: Empty\n').doc));
    expect(titled).not.toMatch(/Infinity|NaN/);
    expect(Number.isFinite(layout(parse('type: force\n').doc).height)).toBe(true);
  });
});

describe('density and notes (B-21, B-34)', () => {
  it('rejects a dense flowchart below the old 800-node threshold', () => {
    const n = 40;
    let src = '';
    for (let i = 0; i < n; i++) src += `n${i}: N${i}\n`;
    for (let i = 0; i < n; i++) for (let k = 1; k <= 8; k++) src += `n${i} -> n${(i + k) % n}\n`;
    const doc = parse(src).doc;
    const found = diagnose(doc);
    expect(found.some(d => /too dense/.test(d.message))).toBe(true);
    expect(() => layout(doc)).toThrow(/too dense/);
  });

  it('rejects more than 400 notes before placement', () => {
    let src = 'a: A\n';
    for (let i = 0; i < 401; i++) src += `note on a: detail ${i}\n`;
    expect(diagnose(parse(src).doc).some(d => /limit is 400/.test(d.message))).toBe(true);
  });

  it('places a few dozen notes quickly', () => {
    let src = 'direction: right\n';
    for (let i = 0; i < 8; i++) src += `n${i}: Step ${i} [api]\n`;
    for (let i = 0; i < 7; i++) src += `n${i} -> n${i + 1}\n`;
    for (let i = 0; i < 40; i++) src += `note on n${i % 8}: remember detail ${i} about this step\n`;
    const t0 = Date.now();
    layout(parse(src).doc);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe('chart diagnostics (B-26, B-27)', () => {
  it('points the connected-nodes hint at the edge and names an unconnected Sankey node once', () => {
    const bubbles = diagnose(parse('type: bubbles\na: A [value=1]\nb: B [value=2]\na -> b\n').doc);
    const hint = bubbles.find(d => /heatgraph/.test(d.message))!;
    expect(hint.line).toBe(4);
    expect(hint.message).toMatch(/a->b/);
    const sankey = diagnose(parse('type: sankey\na: A\nb: B\nc: Lonely\na -> b [value=0]\n').doc);
    const connect = sankey.filter(d => /Connect/.test(d.message));
    expect(connect.map(d => d.message)).toEqual(['Connect c: every Sankey node needs a link']);
    expect(sankey.filter(d => /positive/.test(d.message))).toHaveLength(1);
    const lines = sankey.map(d => d.line);
    expect([...lines].sort((a, b) => a - b)).toEqual(lines);
  });

  it('says an edge into a group is an edge into a group', () => {
    const { diagnostics } = parse('group g: Group {\n  a: A\n}\nb: B\nb -> g\n');
    expect(diagnostics.map(d => d.message).join('\n')).toMatch(/is a group; edges connect nodes/);
    expect(diagnostics.map(d => d.message).join('\n')).not.toMatch(/node and group ids must differ/);
  });
});

describe('state role hint (B-28)', () => {
  it('stays quiet on a state machine', () => {
    const src = 'type: state\nclosed: Closed [round]\nopen: Open [round]\nclosed -> open: lift\nopen -> closed: shut\n';
    const doc = parse(src).doc;
    expect(readingHints(doc, layout(doc)).join('\n')).not.toMatch(/no role/);
  });
});

describe('code bindings and the key (B-37, B-38)', () => {
  it('reports bad bindings with line numbers and does not throw from diagnose', () => {
    const src = `type: sequence
a: A
b: B
a -> b: one [ref=M1, file=src/a.ts, change=new]
a -> b: two [ref=M1, file=../secret.ts, change=sideways]
consumers: nobody
`;
    const { doc } = parse(src);
    const found = diagnose(doc);
    expect(found.some(d => /duplicate ref M1/.test(d.message) && d.line === 5)).toBe(true);
    expect(found.some(d => /relative file path/.test(d.message) && d.line === 5)).toBe(true);
    expect(found.some(d => /change=new, edited or existing/.test(d.message))).toBe(true);
    expect(found.some(d => /Unknown consumer: nobody/.test(d.message))).toBe(true);
    expect(() => layout(doc)).toThrow(/duplicate ref|relative file path/);
  });

  it('does not call a user-styled dashed box unchanged', () => {
    const scene = layout(parse(`title: Code key
type: sequence
consumers: user
user: Caller [external, dashed]
api: Holds API [api]
user -> api: reserve [ref=M1, signature="reserve()", file="src/holds.ts", change=new, method=reserve]
`).doc);
    const svg = renderSvg(scene);
    expect(svg).not.toContain('Grey dashed box = unchanged');
    expect(svg).toContain('Files, methods and tests');
  });
});
