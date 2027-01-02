// One diagram's storage: an ordered commit log, the scene drawn after each commit, and its share keys, in SQLite.
// DiagramDO (do.ts) runs this inside a Durable Object, one per diagram; anything that offers `exec` over a SQLite
// database of its own (Durable Object storage, node:sqlite, bun:sqlite) can run it too.
import {
  HLC, apply, clone, commit, diffText, emptyDoc, parseOps, print, replay, versionOf,
  type Commit, type Doc, type Op,
} from '@scribex/core';
import { aspectFix, caption, diagnose, layout, membershipOf, quality, readingHints, withBudget, type Scene } from '@scribex/layout';
import { headingHeight, renderSvg } from '@scribex/render-svg';
import { toExcalidraw } from '@scribex/excalidraw';
import { readDiagram, queryDiagram } from './read.ts';

/** The part of Durable Object SQL storage (`ctx.storage.sql`) a diagram uses. `exec` runs the statement at once. */
export interface Sql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}

/** a share link's capability: the permanent key, or an expiry and its signature */
export interface Share { key?: string; exp?: number; sig?: string; revoked?: boolean }
export interface ViewQuery { k?: string; exp?: string; sig?: string; who?: string }

/** random bytes, base64url (16 bytes = 22 characters) */
export function secret(bytes = 16): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** constant-time string compare */
export function same(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** the layout quality line every write returns */
export function report(doc: Doc, scene: Scene): string {
  const q = quality(scene, membershipOf(doc));
  const issues = readingHints(doc, scene);
  if (q.nodeOverlaps) issues.push(`${q.nodeOverlaps} node overlaps`);
  if (q.edgeThroughNode) issues.push(`${q.edgeThroughNode} edges through nodes`);
  if (q.labelOverlaps) issues.push(`${q.labelOverlaps} label overlaps`);
  if (q.groupViolations) issues.push(`${q.groupViolations} group overlaps`);
  if (q.crossings > q.edges / 4) issues.push(`${q.crossings} crossings: consider direction: right, or splitting the diagram`);
  const aspect = aspectFix(doc, scene, d => layout(d));
  if (aspect) issues.push(aspect);
  const height = scene.height + headingHeight(scene);
  const sep = issues.some(h => h.includes('\n')) ? '\n' : '; ';
  return `quality ${q.score}/100 · ${q.nodes} nodes · ${q.edges} edges · ${q.crossings} crossings · ${scene.width}×${height}px${issues.length ? '\nissues: ' + issues.join(sep) : ''}`;
}

/**
 * One diagram. `sql` must be this diagram's own database; `id` is a stable name for it that signed links are bound
 * to (a Durable Object passes `ctx.id.toString()`).
 */
export class Diagram {
  private head: Doc | null = null;
  private scene: Scene | null = null;
  private clock = new HLC('mcp');

  constructor(private sql: Sql, private id: string) {
    sql.exec(`CREATE TABLE IF NOT EXISTS commits (key TEXT PRIMARY KEY, parent TEXT, version TEXT, ops TEXT, msg TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
    // the scene as drawn after each commit, so history replays exactly what people saw (layout is seeded by the
    // previous scene, so re-laying out an old version from scratch could differ)
    sql.exec(`CREATE TABLE IF NOT EXISTS scenes (key TEXT PRIMARY KEY, scene TEXT)`);
  }

  private commits(until?: string): Commit[] {
    const rows = until
      ? this.sql.exec(`SELECT * FROM commits WHERE key <= ? ORDER BY key`, until).toArray()
      : this.sql.exec(`SELECT * FROM commits ORDER BY key`).toArray();
    return rows.map(r => ({ key: r.key as string, parent: r.parent as string, version: r.version as string, ops: JSON.parse(r.ops as string), msg: (r.msg as string) || undefined }));
  }

  private load(): Doc {
    if (!this.head) {
      const log = this.commits();
      this.head = replay(log);
      if (log.length) this.clock.observe(log[log.length - 1].key);
      const s = this.kv('scene');
      this.scene = s ? JSON.parse(s) : null;
    }
    return this.head;
  }

  private write(ops: Op[], msg?: string) {
    const doc = this.load();
    const r = commit(doc, ops, this.clock, msg);
    // Validate chart data and compute the next scene before persisting a revision.
    // Stable layout: seed ordering from the previous scene so small edits don't reshuffle.
    const next = layout(r.doc, this.scene ? { prev: this.scene } : {});
    this.sql.exec(`INSERT INTO commits VALUES (?, ?, ?, ?, ?)`, r.commit.key, r.commit.parent, r.commit.version, JSON.stringify(r.commit.ops), msg ?? null);
    this.head = r.doc;
    this.scene = next;
    const json = JSON.stringify(next);
    this.setKv('scene', json);
    this.sql.exec(`INSERT OR REPLACE INTO scenes VALUES (?, ?)`, r.commit.key, json);
    return r;
  }

  exists(): boolean { return this.sql.exec(`SELECT 1 FROM commits LIMIT 1`).toArray().length > 0; }

  private kv(k: string): string | undefined { return this.sql.exec(`SELECT v FROM kv WHERE k = ?`, k).toArray()[0]?.v as string | undefined; }
  private setKv(k: string, v: string) { this.sql.exec(`INSERT OR REPLACE INTO kv VALUES (?, ?)`, k, v); }

  /** true only for the user who created the diagram; a missing diagram and someone else's look the same */
  owns(who: string): boolean { return this.exists() && this.kv('owner') === who; }

  /**
   * Read-only view links. `link` returns the permanent link (anyone holding it can view), `rotate` replaces the keys
   * so every earlier link (permanent and signed) stops working, `revoke` turns links off until the next rotate.
   * `ttl` (seconds) returns a signed link that expires instead of the permanent one.
   */
  async share(action: string, ttl?: number): Promise<Share> {
    if (action === 'rotate') this.newKeys();
    if (action === 'revoke') { this.sql.exec(`DELETE FROM kv WHERE k IN ('readkey', 'signkey')`); return { revoked: true }; }
    const key = this.kv('readkey'), sk = this.kv('signkey');
    if (!key || !sk) return { revoked: true };
    if (ttl !== undefined) {
      if (typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl <= 0) throw new Error('ttl must be a positive number of seconds');
      const exp = Math.floor(Date.now() / 1000) + Math.min(Math.floor(ttl), 30 * 86400);
      return { exp, sig: await hmac(sk, `${this.id}|${exp}`) };
    }
    return { key };
  }

  private newKeys() { this.setKv('readkey', secret()); this.setKv('signkey', secret(32)); }

  /** may this read-only request see the diagram? (permanent key, or an unexpired signature) */
  private async readable(q: ViewQuery): Promise<boolean> {
    const key = this.kv('readkey'), sk = this.kv('signkey');
    if (!key || !sk || !this.exists()) return false;
    if (q.k) return same(q.k, key);
    const exp = Number(q.exp);
    if (!q.sig || !Number.isInteger(exp) || exp < Date.now() / 1000) return false;
    return same(q.sig, await hmac(sk, `${this.id}|${exp}`));
  }

  /** everything the read-only endpoints serve, after the capability check; null means 404 */
  async view(kind: string, q: ViewQuery, theme?: string, at?: string, compare = false): Promise<string | null> {
    if (!(q.who ? this.owns(q.who) : await this.readable(q))) return null;
    if (kind === 'svg') return this.svg(theme, at, compare);
    if (kind === 'excalidraw') return this.excalidraw(theme, at);
    if (kind === 'scene.json') return JSON.stringify(compare ? this.compared(at) : this.sceneAt(at));
    if (kind === 'log.json') return JSON.stringify(this.sql.exec(`SELECT key, version, msg FROM commits ORDER BY key`).toArray());
    return null;
  }

  create(source: string, owner: string, title?: string) {
    if (this.exists()) return { error: 'diagram already exists' };
    const p = parseOps(source, 'doc');
    if (title) p.ops.unshift({ op: 'set_meta', key: 'title', value: title });
    const draft = emptyDoc();
    apply(draft, p.ops);
    const diagnostics = [...p.diagnostics, ...diagnose(draft).filter(d => !p.diagnostics.some(p0 => p0.line === d.line && p0.message === d.message))];
    const errors = diagnostics.filter(d => d.severity === 'error');
    if (errors.length) return { error: 'diagram has errors', diagnostics };
    this.setKv('owner', owner);
    this.newKeys();
    return withBudget(12_000, () => {
      const r = this.write(p.ops, 'create');
      return { version: r.commit.version, key: r.commit.key, diagnostics, report: report(r.doc, this.scene!) };
    });
  }

  patch(text: string, message?: string) {
    const doc = this.load();
    const p = parseOps(text, 'patch', doc);
    const current = versionOf(doc);
    if (p.base && p.base !== current) {
      return { ok: false, conflict: true, version: current, error: `base ${p.base} is stale; current version is ${current}. Re-read and retry, or drop @base.` };
    }
    const errors = p.diagnostics.filter(d => d.severity === 'error');
    if (errors.length) return { ok: false, version: current, diagnostics: p.diagnostics };
    const next = clone(doc);
    const problems = apply(next, p.ops);
    if (problems.length) return { ok: false, version: current, error: problems.join('\n'), problems, diagnostics: p.diagnostics };
    const chart = diagnose(next).filter(d => d.severity === 'error' && !p.diagnostics.some(p0 => p0.message === d.message));
    if (chart.length) return { ok: false, version: current, diagnostics: [...p.diagnostics, ...chart], problems };
    if (versionOf(next) === current) {
      return withBudget(12_000, () => ({ ok: true, version: current, applied: '', problems, diagnostics: p.diagnostics, report: this.scene ? report(doc, this.scene) : '' }));
    }
    const before = doc;
    return withBudget(12_000, () => {
      const r = this.write(p.ops, message);
      return { ok: true, version: r.commit.version, key: r.commit.key, applied: diffText(before, r.doc).split('\n').slice(1).join('\n').trim(), problems: r.problems, diagnostics: p.diagnostics, report: report(r.doc, this.scene!) };
    });
  }

  read(view: string, around?: string[], depth?: number) {
    if (view !== 'outline' && view !== 'full' && view !== 'neighborhood') throw new Error(`unknown view '${view}' (use outline, full or neighborhood)`);
    const doc = this.load();
    if (view === 'neighborhood') {
      if (!around?.length) throw new Error('view=neighborhood needs around');
      const missing = around.filter(id => !doc.nodes.has(id) && !doc.groups.has(id));
      if (missing.length) throw new Error(`unknown id: ${missing.join(', ')}`);
    }
    return readDiagram(doc, view, around, depth);
  }

  query(args: Record<string, unknown>) {
    try { return { text: queryDiagram(this.load(), args) }; }
    catch (error) { return { error: String(error instanceof Error ? error.message : error) }; }
  }

  history(limit = 50) {
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error('limit must be an integer from 1 to 500');
    return this.sql.exec(`SELECT key, version, ops, msg FROM commits ORDER BY key DESC LIMIT ?`, limit).toArray()
      .map(r => ({ key: r.key, version: r.version, ops: JSON.parse(r.ops as string).length, msg: r.msg }));
  }

  at(key: string) {
    const row = this.sql.exec(`SELECT 1 FROM commits WHERE key = ?`, key).toArray()[0];
    if (!row) return { error: `no commit '${key}'` };
    const past = replay(this.commits(key));
    return { version: versionOf(past), source: print(past), diffToHead: diffText(past, this.load()) };
  }

  private sceneAt(at?: string): Scene {
    if (at) {
      // the latest commit at or before `at`, as it was drawn then
      const row = this.sql.exec(`SELECT scene FROM scenes WHERE key <= ? ORDER BY key DESC LIMIT 1`, at).toArray()[0];
      return row ? (JSON.parse(row.scene as string) as Scene) : layout(replay(this.commits(at)));
    }
    this.load();
    return this.scene ?? layout(this.head!);
  }

  /** the scene as drawn at `at` (or now), with what that version changed highlighted and summarized */
  private compared(at?: string): Scene {
    const scene = structuredClone(this.sceneAt(at));
    const keys = (at ? this.sql.exec(`SELECT key FROM commits WHERE key <= ? ORDER BY key DESC LIMIT 2`, at)
      : this.sql.exec(`SELECT key FROM commits ORDER BY key DESC LIMIT 2`)).toArray().map(r => r.key as string);
    if (keys.length === 2) {
      const log = this.commits(keys[0]), now = replay(log), before = replay(log.slice(0, -1));
      // a chart draws the old values itself (dashed marks, grey unchanged bars), so it is laid out against them
      if (now.meta.type === 'chart') return layout(now, { compare: before });
      caption(scene, now, undefined, before);
    }
    return scene;
  }

  svg(theme?: string, at?: string, compare = false): string | null {
    return this.exists() ? renderSvg(compare ? this.compared(at) : this.sceneAt(at), { theme }) : null;
  }

  /** native, editable Excalidraw scene with Scribex's layout */
  excalidraw(theme?: string, at?: string): string | null {
    return this.exists() ? JSON.stringify(toExcalidraw(this.sceneAt(at), { theme: theme === 'dark' ? 'dark' : 'light' })) : null;
  }
}
