import { DiagramError } from './diagnose.ts';

/** One clock for a request. Nested layouts keep the earlier deadline instead of starting a fresh 12s. */
let deadline = Number.POSITIVE_INFINITY;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function checkBudget() {
  if (now() >= deadline) throw new DiagramError('Layout stopped: this diagram exceeded the time budget. Split it or remove edges.', []);
}

/**
 * Run `fn` on a shared deadline. A layout started inside another `withBudget` (lint, a tool call)
 * does not get its own 12 seconds; it stops when the outer one does.
 */
export function withBudget<T>(budgetMs: number, fn: () => T): T {
  const previous = deadline;
  const cap = now() + budgetMs;
  deadline = Number.isFinite(previous) ? Math.min(previous, cap) : cap;
  try { return fn(); }
  finally { deadline = previous; }
}
