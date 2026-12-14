/** Source line of a node, edge or group. Kept off the object so print/equality ignore it. */
const lines = new WeakMap<object, number>();

export function setLine(obj: object, line: number): void {
  if (line > 0) lines.set(obj, line);
}

export function lineOf(obj: object | undefined): number {
  return (obj && lines.get(obj)) || 1;
}

export function hasLine(obj: object | undefined): boolean {
  return !!obj && lines.has(obj);
}

/** Settings have no object of their own, so their source line is kept on the document. */
const metaLines = new WeakMap<object, Map<string, number>>();

export function setMetaLine(doc: object, key: string, line: number): void {
  if (line <= 0) return;
  let m = metaLines.get(doc);
  if (!m) { m = new Map(); metaLines.set(doc, m); }
  m.set(key, line);
}

export function metaLine(doc: object, key: string): number {
  return metaLines.get(doc)?.get(key) ?? 1;
}

export function copyMetaLines(from: object, to: object): void {
  const m = metaLines.get(from);
  if (m) metaLines.set(to, new Map(m));
}
