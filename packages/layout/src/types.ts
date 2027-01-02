import type { Doc, Arrow, Line, Shape, Style } from '@scribex/core';

export type Direction = 'down' | 'right' | 'up' | 'left';

/** A `type: chart` mark, already placed: every coordinate is relative to its node's x and y. */
export type PlotMark =
  | { kind: 'grid'; /** value ticks, along y (series) or x (bars) */ ticks: { at: number; label: string }[]; cats: { at: number; label: string }[]; across: boolean; w: number; h: number; zero: number }
  | { kind: 'line' | 'step'; color: number; d: string; /** the compared version's path, drawn dashed behind */ was?: string;
      points: { x: number; y: number; tip: string; dot: boolean }[]; end: { x: number; y: number; ly: number; value: string; name: string } }
  | { kind: 'bar'; color: number; dim: boolean; zero: number; len: number; bh: number; label: string; /** right edge of the name */ nameX: number; labelW: number; value: string; valueX: number;
      was?: { at: number; text: string } }
  | { kind: 'rule'; /** across a series plot at this y, or down a bar plot at this x */ y: number; w: number; text: string; critical: boolean; vertical?: boolean }
  | { kind: 'note'; x: number; h: number; text: string; cardX: number; cardW: number }
  | { kind: 'stat'; label: string; value: string; unit?: string; valueW: number; desc: string[];
      delta?: { dir: 'up' | 'down' | 'flat'; good?: boolean; text: string }; spark?: { d: string; end: [number, number] };
      meter?: { fill: number; text: string }; rows: { label: number; value: number; delta: number; extra: number; desc: number } };

export interface SceneNode {
  plot?: PlotMark;
  mark?: { kind: string; branch: boolean; title: string; label?: [number, number]; /** radians; text runs along the radius instead of the arc */ labelAngle?: number; sector?: [number, number, number, number] };
  bar?: boolean;
  site?: { title: string; width: number; polygon?: [number, number][] };
  cell?: boolean;
  cellTitle?: string;
  heat?: number; // 0..1, normalized across the view
  bubbleRadius?: number;
  id: string;
  /** top-left */
  x: number;
  y: number;
  w: number;
  h: number;
  shape: Shape;
  /** title lines (semibold) */
  lines: string[];
  /** description lines (regular, smaller): the part of the label after ' | ' */
  sub?: string[];
  style?: Style;
}
export interface SceneLabel { x: number; y: number; w: number; h: number; lines: string[] }
export interface SceneEdge {
  band?: number;
  description?: string;
  id: string;
  from: string;
  to: string;
  /** flat [x0,y0,x1,y1,...] orthogonal polyline from `from` to `to` */
  points: number[];
  label?: SceneLabel;
  line: Line;
  arrow: Arrow;
  style?: Style;
}
export interface SceneGroup { id: string; x: number; y: number; w: number; h: number; label: string; /** the part of the label after ' | ' */ desc?: string; /** full label when the drawn title is cut short */ tip?: string; depth: number; style?: Style }
/** One message's contract in a code diagram's panel; every array is already wrapped to the panel width. */
export interface ContractRow { ref: string; edge: string; signature: string[]; code: string[]; types: string[]; tests: string[] }
export interface Scene {
  /** the contract panel of a code diagram, drawn to the right of the sequence */
  contracts?: { x: number; y: number; width: number; height: number; indent: number; files: { path: string; change: string }[]; rows: ContractRow[] };
  field?: number[];
  heatScale?: { min: number; max: number };
  guide?: string[];
  /** `goal:` wrapped, drawn in bold under the title */
  goal?: string[];
  /** what changed since the compared version, one entry per change, wrapped; drawn above the diagram with a marker */
  changes?: { kind: 'added' | 'removed' | 'changed' | 'more'; lines: string[] }[];
  decisionId?: string;
  compact?: boolean;
  /** unconnected groups were drawn as swimlanes; a later layout keeps that mode */
  lanes?: boolean;
  width: number;
  height: number;
  direction: Direction;
  title?: string;
  theme?: string;
  nodes: SceneNode[];
  edges: SceneEdge[];
  groups: SceneGroup[];
  /** ids from the doc's `focus:`; renderers dim everything else */
  focus?: string[];
  stats: { ms: number; crossings: number };
}

export interface LayoutOptions {
  /** internal: lay the diagram out as one piece, without packing its unconnected groups */
  unpacked?: boolean;
  legend?: boolean;
  /** Turn off automatic flow labels, decision recap and fitting. */
  reading?: boolean;
  /** Semantic comparison, independent of prev geometry. */
  compare?: Doc;
  direction?: Direction;
  /** previous scene: keeps node order stable across edits (for diffs and replay) */
  prev?: Scene;
  nodeSep?: number;
  rankSep?: number;
  /** max text width before wrapping */
  wrapWidth?: number;
  /** coordinate assignment: 'blocks' (default; straight long edges, rigid group sides) or 'qp' (per-layer QP) */
  placement?: 'blocks' | 'qp';
  /** layering: 'network-simplex' (default; minimal total edge length) or 'longest-path' */
  layering?: 'network-simplex' | 'longest-path';
  /** Stop layout after this many milliseconds. Default 12000. */
  budgetMs?: number;
}
