import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { parse } from '@scribex/core';
import { toMermaid } from '../src/mermaid.ts';

// node with tsx preloaded: about a third of `npx tsx` per launch (npx resolves the package every time)
const cli = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const run = (args: string[], input?: string) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ['--import', 'tsx', cli, ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }) };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, out: String(err.stdout ?? ''), err: String(err.stderr ?? '') };
  }
};

describe('CLI flags and mermaid (B-12, B-14)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scribex-'));
  const file = join(dir, 'd.dgm');
  writeFileSync(file, 'title: Checkout: v2 #1\na: A\nb: B\na -> b\n');

  it('rejects a bad direction, theme and scale without a stack trace', () => {
    for (const args of [['render', file, '--direction', 'sideways'], ['render', file, '--theme', 'neon'], ['render', file, '--scale', 'abc'], ['render', file, '--scale', '0'], ['render', file, '--scale', '100']]) {
      const r = run(args);
      expect(r.code, args.join(' ')).not.toBe(0);
      expect(r.err, args.join(' ')).not.toMatch(/at |\.ts:\d+/);
    }
    const missing = run(['render', join(dir, 'nope.dgm')]);
    expect(missing.err).toMatch(/no such file/);
    expect(missing.err).not.toMatch(/Error:/);
  });

  it('quotes a mermaid title and warns when a chart is exported as a flowchart', () => {
    const mm = toMermaid(parse('title: Checkout: v2 #1\na: A\n').doc);
    expect(mm.startsWith('---\ntitle: "Checkout: v2 #1"\n---\n')).toBe(true);
    const titled = parse('title: "has: colon\\nline"\na: A\n').doc;
    expect(toMermaid(titled)).toContain('title: "has: colon\\nline"');
    expect(toMermaid(parse('type: sunburst\na: A [value=1]\nb: B [value=2]\n').doc)).toMatch(/%% Scribex type sunburst/);
  });

  it('lint prints the hint and the title band in the size', () => {
    writeFileSync(file, 'db: Postgres [cylindr]\n');
    const r = run(['lint', file]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/cylinder/);
    writeFileSync(file, 'title: Titled\na: A\nb: B\na -> b\n');
    const ok = run(['lint', file]);
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/x\d+/);
    //  the title band is 44px on top of the scene
    const sceneH = Number(/x(\d+)/.exec(ok.out)![1]);
    expect(sceneH).toBeGreaterThan(44);
  });
});
