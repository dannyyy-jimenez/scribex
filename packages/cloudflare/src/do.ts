import { DurableObject } from 'cloudflare:workers';
import { Diagram, type Share, type ViewQuery } from './diagram.ts';

/**
 * One Durable Object per diagram: a single writer with its commit log in the object's own SQLite storage.
 * Export it from your Worker and bind it (wrangler.jsonc `durable_objects` and a `new_sqlite_classes` migration).
 */
export class DiagramDO extends DurableObject {
  private d: Diagram;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.d = new Diagram(ctx.storage.sql, ctx.id.toString());
  }

  exists(): boolean { return this.d.exists(); }
  owns(who: string): boolean { return this.d.owns(who); }
  share(action: string, ttl?: number): Promise<Share> { return this.d.share(action, ttl); }
  view(kind: string, q: ViewQuery, theme?: string, at?: string, compare = false) { return this.d.view(kind, q, theme, at, compare); }
  create(source: string, owner: string, title?: string) { return this.d.create(source, owner, title); }
  patch(text: string, message?: string) { return this.d.patch(text, message); }
  read(view: string, around?: string[], depth?: number) { return this.d.read(view, around, depth); }
  query(args: Record<string, unknown>) { return this.d.query(args); }
  history(limit = 50) { return this.d.history(limit); }
  at(key: string) { return this.d.at(key); }
  svg(theme?: string, at?: string, compare = false) { return this.d.svg(theme, at, compare); }
  excalidraw(theme?: string, at?: string) { return this.d.excalidraw(theme, at); }
}
