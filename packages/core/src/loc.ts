/** Source line of a node, edge or group. Kept off the object so print/equality ignore it. */
const lines = new WeakMap<object, number>();

export function setLine(obj: object, line: number): void {
  if (line > 0) lines.set(obj, line);
}

export function lineOf(obj: object | undefined): number {
  return (obj && lines.get(obj)) || 1;
}
