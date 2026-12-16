import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { parse } from '@scribex/core';
import { toMermaid } from '../src/mermaid.ts';

// The CLI under test: the source by default, or a built file (SCRIBEX_CLI=dist-npm/scribex/dist/cli.js).
// It runs on Node (with tsx preloaded for the source: about a third of `npx tsx` per launch), or on Bun with
// SCRIBEX_CLI_RUNTIME=bun, which CI also does so that `bunx --bun scribex` keeps working.
const cli = process.env.SCRIBEX_CLI ? resolve(process.env.SCRIBEX_CLI) : fileURLToPath(new URL('../src/main.ts', import.meta.url));
const bun = process.env.SCRIBEX_CLI_RUNTIME === 'bun';
const launch: [string, string[]] = bun ? ['bun', [cli]] : [process.execPath, cli.endsWith('.ts') ? ['--import', 'tsx', cli] : [cli]];
const run = (args: string[], input?: string) => {
  try {
    return { code: 0, out: execFileSync(launch[0], [...launch[1], ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }) };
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
  }, 20_000);

  it('quotes a mermaid title and warns when a chart is exported as a flowchart', () => {
    const mm = toMermaid(parse('title: Checkout: v2 #1\na: A\n').doc);
    expect(mm.startsWith('---\ntitle: "Checkout: v2 #1"\n---\n')).toBe(true);
    const titled = parse('title: "has: colon\\nline"\na: A\n').doc;
    expect(toMermaid(titled)).toContain('title: "has: colon\\nline"');
    expect(toMermaid(parse('type: sunburst\na: A [value=1]\nb: B [value=2]\n').doc)).toMatch(/%% Scribex type sunburst/);
  });

  it('runs every command', () => {
    const a = join(dir, 'a.dgm'), b = join(dir, 'b.dgm'), log = join(dir, 'log.jsonl');
    writeFileSync(a, 'title: Checkout\napi: API [api]\ndb: Postgres | orders [storage]\napi -> db: reads\n');
    writeFileSync(b, 'title: Checkout\napi: API [api]\ndb: Postgres | orders, users [storage]\nq: Queue [infra]\napi -> db: reads\napi -> q\n');
    const ok = (args: string[], input?: string) => { const r = run(args, input); expect(r.code, args.join(' ') + '\n' + (r.err ?? '')).toBe(0); return r.out; };
    expect(ok(['render', b])).toMatch(/^<svg /);
    expect(ok(['render', '-'], readFileSync(b, 'utf8'))).toMatch(/^<svg /);
    expect(ok(['render', b, '--compare', a])).toContain('class="mk added"');
    expect(ok(['render', b, '--mermaid'])).toMatch(/^---\ntitle: "Checkout"\n---\nflowchart/);
    expect(JSON.parse(ok(['lint', b, '--json'])).quality.score).toBeGreaterThan(0);
    expect(ok(['fmt', b])).toContain('q: Queue [infra]');
    expect(ok(['outline', b])).toContain('Queue');
    expect(ok(['query', b, 'impact', 'db'])).toContain('api');
    expect(ok(['query', b, 'path', 'api', 'db'])).toContain('db');
    expect(ok(['query', b, 'cycles'])).toBeTruthy();
    const batch = ok(['query', b, '-'], 'impact db\n# skipped\npath api db\nimpact nope\ncycles\n');
    expect(batch).toMatch(/^## 1\. impact db\nimpact db: .*\n1: api\n\n## 2\. path api db\n/);
    expect(batch).toContain('## 3. impact nope\nerror: Unknown node');
    expect(batch).toContain('## 4. cycles\ncycles: none');
    // patch lines change the diagram in memory for the questions after them, and never write the file
    const before = readFileSync(b, 'utf8');
    const what = ok(['query', b, '-'], 'impact db\n+ web: Web\n+ web -> api\nimpact db\n+ nope -> \nimpact db\n');
    expect(what).toContain('## 2. patch (2 lines)\napplied 2 changes in memory');
    expect(what.split('## 3.')[1].split('## 4.')[0]).toContain('web');
    expect(what.split('## 1.')[1].split('## 2.')[0]).not.toContain('web');
    expect(what).toMatch(/## 4\. patch \(1 line\)\nerror: /);
    expect(readFileSync(b, 'utf8')).toBe(before);
    const patch = ok(['diff', a, b]);
    expect(ok(['patch', a, '-'], patch)).toContain('orders, users');
    ok(['commit', log, '-', '--actor', 't', '-m', 'one'], '+ api: API [api]\n');
    ok(['commit', log, '-', '--actor', 't', '-m', 'two'], '+ db: Postgres [storage]\n+ api -> db\n');
    expect(ok(['history', log])).toContain('two');
    expect(ok(['replay', log, '--step', '1'])).toContain('api');
    // PNG needs the optional @resvg/resvg-js, installed for the source CLI in this repo
    if (!process.env.SCRIBEX_CLI) {
      const png = join(dir, 'b.png');
      ok(['render', b, '-o', png]);
      expect([...readFileSync(png).subarray(1, 4)].map(c => String.fromCharCode(c)).join('')).toBe('PNG');
    }
  }, 30_000);

  it('rejects a negative scale, a valueless direction, and --json before the file (B-29)', () => {
    const scale = run(['render', file, '--scale', '-1', '-o', join(dir, 's.svg')]);
    expect(scale.code).not.toBe(0);
    expect(scale.err).toMatch(/--scale/);
    const direction = run(['render', file, '--direction']);
    expect(direction.code).not.toBe(0);
    expect(direction.err).toMatch(/--direction needs a value/);
    const lint = run(['lint', '--json', file]);
    expect(lint.code).toBe(0);
    expect(JSON.parse(lint.out).quality.score).toBeGreaterThan(0);
  }, 20_000);

  it('lint prints a patch for missing roles and a bad aspect (E-39)', () => {
    let src = 'direction: right\n';
    for (let i = 0; i < 6; i++) src += `n${i}: Step ${i}\n`;
    for (let i = 0; i < 5; i++) src += `n${i} -> n${i + 1}\n`;
    writeFileSync(file, src);
    const r = run(['lint', file]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('~ n0 [role=compute]');
    expect(r.out).toContain('# and 3 more');
    expect(r.out).toMatch(/^direction: down$/m);
  }, 20_000);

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
  }, 20_000);
});

describe('query batch lines (B-79, B-80, B-81)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scribex-query-'));
  const file = join(dir, 'q.dgm');
  writeFileSync(file, [
    'users: Users',
    'api: API',
    'auth: Auth',
    'pg: Postgres',
    '"my svc": My Service',
    'users -> api',
    'api -> auth',
    'api -> pg',
    'auth -> pg',
    '"my svc" -> pg',
    '',
  ].join('\n'));

  it('treats a patch sign with no space as a what-if, and leaves a question as a question (B-79)', () => {
    const r = run(['query', file, '-'], '+x -> pg\nimpact pg\n');
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/## 1\. patch \(1 line\)\napplied 1 change in memory/);
    expect(r.out).not.toMatch(/op must be/);
    expect(r.out).not.toMatch(/unchanged for the questions/);
    const impact = r.out.split('## 2. impact pg\n')[1];
    expect(impact).toMatch(/1: .*\bx\b/);
    // a plain question does not start with +, ~ or -
    const plain = run(['query', file, '-'], 'impact pg\npath users pg\ncycles\n');
    expect(plain.code, plain.err).toBe(0);
    expect(plain.out).toMatch(/## 1\. impact pg\nimpact pg:/);
    expect(plain.out).toMatch(/## 2\. path users pg\npath users to pg:/);
    expect(plain.out).toMatch(/## 3\. cycles\ncycles: none/);
    expect(plain.out).not.toMatch(/## \d+\. patch/);
  }, 20_000);

  it('rejects --avoid and --depth with no value, and still answers the other questions (B-80)', () => {
    const avoid = run(['query', file, 'path', 'users', 'pg', '--avoid']);
    expect(avoid.code).toBe(1);
    expect(avoid.err).toMatch(/query: --avoid needs ids/);
    expect(avoid.out).not.toMatch(/hops/);
    const depth = run(['query', file, 'impact', 'pg', '--depth']);
    expect(depth.code).toBe(1);
    expect(depth.err).toMatch(/query: --depth needs a number/);
    expect(depth.out).not.toMatch(/upstream/);
    const batch = run(['query', file, '-'], 'path users pg --avoid\nimpact pg\nimpact pg --depth\ncycles\n');
    expect(batch.code, batch.err).toBe(0);
    expect(batch.out).toContain('## 1. path users pg --avoid\nerror: --avoid needs ids');
    expect(batch.out).not.toContain('--avoid true');
    expect(batch.out).toMatch(/## 2\. impact pg\nimpact pg:/);
    expect(batch.out).toContain('## 3. impact pg --depth\nerror: --depth needs a number');
    expect(batch.out).not.toContain('--depth true');
    expect(batch.out).toContain('## 4. cycles\ncycles: none');
    const kept = run(['query', file, 'path', 'users', 'pg', '--avoid', 'auth', '--depth', '2']);
    expect(kept.code, kept.err).toBe(0);
    expect(kept.out).toMatch(/path users to pg avoiding auth within 2 hops/);
  }, 20_000);

  it('keeps a quoted id as one token, single and double quotes (B-81)', () => {
    const batch = run(['query', file, '-'], 'impact "my svc"\nimpact "pg"\nimpact \'pg\'\npath "users" "pg" --avoid "auth"\n');
    expect(batch.code, batch.err).toBe(0);
    expect(batch.out).toContain('## 1. impact my svc\nerror: Unknown node or group: my svc');
    expect(batch.out).not.toContain('"my');
    expect(batch.out).not.toContain('Unknown node or group: "pg"');
    expect(batch.out).toMatch(/## 2\. impact pg\nimpact pg:/);
    expect(batch.out).toMatch(/## 3\. impact pg\nimpact pg:/);
    expect(batch.out).toMatch(/## 4\. path users pg --avoid auth\npath users to pg avoiding auth:/);
    // the same id a single question receives from the shell
    const single = run(['query', file, 'impact', 'my svc']);
    expect(single.code).toBe(1);
    expect(single.err).toContain('query: Unknown node or group: my svc');
  }, 20_000);
});

describe('scribex plan', () => {
  const intent = fileURLToPath(new URL('../../../examples/intent', import.meta.url));
  it('plans a folder of intent diagrams into waves and writes the map', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scribex-plan-'));
    const r = run(['plan', intent, '--done', 'promo', '-o', join(dir, 'map.dgm')]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain('3 tasks in 2 waves; up to 2 agents at once\nwave 1: gift, promo\nwave 2: receipt\nready now: gift\ndone: promo');
    expect(parse(readFileSync(join(dir, 'map.dgm'), 'utf8')).diagnostics).toEqual([]);
  }, 20_000);
  it('rejects --done with no value (B-40)', () => {
    const r = run(['plan', intent, '--done']);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/--done needs/);
  }, 20_000);
  it('exits 2 and lists the problems when agents could collide', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scribex-plan-'));
    writeFileSync(join(dir, 'a.dgm'), 'intent: E\ntask: a\nneeds: b\ncheck: t\nx: X\n');
    writeFileSync(join(dir, 'b.dgm'), 'intent: E\ntask: b\nneeds: a\ncheck: t\nx: X\n');
    const r = run(['plan', dir]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/not safe to hand to parallel agents yet:\n {2}cycle: (a -> b -> a|b -> a -> b)/);
  }, 20_000);
});
