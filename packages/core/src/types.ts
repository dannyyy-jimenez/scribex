export type Shape =
  | 'box' | 'round' | 'pill' | 'cylinder' | 'diamond' | 'circle' | 'hexagon' | 'note' | 'text' | 'initial' | 'final';
export type Line = 'solid' | 'dashed' | 'thick';
export type Arrow = 'end' | 'both' | 'none';
export type Style = Record<string, string>;

export interface Node {
  id: string;
  label: string;
  shape: Shape;
  group?: string;
  style?: Style;
}
export interface Edge {
  id: string;
  from: string;
  to: string;
  label?: string;
  line: Line;
  arrow: Arrow;
  style?: Style;
}
export interface Group {
  id: string;
  label: string;
  parent?: string;
  style?: Style;
}
/** The diagram document. Map insertion order is declaration order and is part of state. */
export interface Doc {
  meta: Record<string, string>;
  nodes: Map<string, Node>;
  edges: Map<string, Edge>;
  groups: Map<string, Group>;
}

/**
 * Operations. Every mutation is one of these; parse, patch, diff and replay all speak ops.
 * `put_*` is an upsert that merges only the fields present. `null` unsets.
 */
export type Op =
  | { op: 'put_node'; id: string; label?: string; shape?: Shape; group?: string | null; style?: Record<string, string | null>; implicit?: boolean; /** source line, for diagnostics */ row?: number }
  | { op: 'del_node'; id: string; row?: number }
  | { op: 'put_edge'; id: string; from: string; to: string; label?: string | null; line?: Line; arrow?: Arrow; style?: Record<string, string | null>; row?: number }
  | { op: 'del_edge'; id: string; row?: number }
  | { op: 'put_group'; id: string; label?: string; parent?: string | null; style?: Record<string, string | null>; row?: number }
  | { op: 'del_group'; id: string; row?: number }
  | { op: 'set_meta'; key: string; value: string | null; row?: number };

export interface Diagnostic {
  line: number;
  col: number;
  severity: 'error' | 'warning';
  message: string;
  hint?: string;
}

export const emptyDoc = (): Doc => ({ meta: {}, nodes: new Map(), edges: new Map(), groups: new Map() });

export const SHAPES: readonly Shape[] = ['box', 'round', 'pill', 'cylinder', 'diamond', 'circle', 'hexagon', 'note', 'text', 'initial', 'final'];
export const SHAPE_ALIASES: Record<string, Shape> = {
  box: 'box', rect: 'box', rectangle: 'box', square: 'box',
  round: 'round', rounded: 'round', service: 'round',
  pill: 'pill', stadium: 'pill', terminal: 'pill', start: 'pill', end: 'pill', queue: 'pill',
  cylinder: 'cylinder', db: 'cylinder', database: 'cylinder', store: 'cylinder',
  diamond: 'diamond', decision: 'diamond', rhombus: 'diamond', condition: 'diamond', choice: 'diamond',
  circle: 'circle', event: 'circle',
  hexagon: 'hexagon', hex: 'hexagon',
  note: 'note', doc: 'note', document: 'note', file: 'note',
  text: 'text', plain: 'text', label: 'text',
  initial: 'initial', init: 'initial', dot: 'initial',
  final: 'final', stop: 'final', done: 'final',
};
/** `intent` first: in an intent, the planning keys after it are read as settings (see PLAN_KEYS) */
export const META_KEYS = ['intent', 'task', 'needs', 'repo', 'owns', 'check', 'covers', 'direction', 'title', 'goal', 'theme', 'spacing', 'type', 'x', 'y', 'color', 'consumers', 'focus'] as const;
/**
 * Keys that mean a setting only in a diagram that names an `intent:`. Elsewhere they stay ordinary node ids, so a
 * flowchart with a `check: Check stock` step keeps working.
 */
export const PLAN_KEYS: readonly string[] = ['task', 'needs', 'repo', 'owns', 'check', 'covers'];
/** Keys that mean a setting only under `type: chart` (the category axis and the value axis); elsewhere they are node ids. */
export const CHART_KEYS: readonly string[] = ['x', 'y'];
/** The marks of `type: chart`, written as bare words (`[step]`) and stored as style.mark. */
export const CHART_MARKS: readonly string[] = ['line', 'step', 'bar', 'stat', 'rule'];
export const DIRECTION_ALIASES: Record<string, string> = {
  down: 'down', tb: 'down', td: 'down', vertical: 'down', top: 'down',
  right: 'right', lr: 'right', horizontal: 'right',
  up: 'up', bt: 'up',
  left: 'left', rl: 'left',
};

/** Semantic roles drive colour (see docs/DESIGN.md). Stored as style.role. */
export const ROLES = ['external', 'infra', 'compute', 'storage', 'api', 'error'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_ALIASES: Record<string, Role> = {
  external: 'external', neutral: 'external', client: 'external', thirdparty: 'external',
  infra: 'infra', infrastructure: 'infra', orchestration: 'infra', platform: 'infra',
  compute: 'compute', agent: 'compute', execution: 'compute', worker: 'compute', runtime: 'compute',
  storage: 'storage', data: 'storage', dependency: 'storage', persistence: 'storage',
  api: 'api', communication: 'api', network: 'api', interface: 'api',
  error: 'error', failure: 'error', fault: 'error',
};
