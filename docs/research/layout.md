# Layered layout: techniques, sources and measurements

This note covers the crossing-reduction work in `packages/layout` (`layered.ts`, `order.ts`). For each technique it
gives the source, what is known about it, how dgm's version differs, and what it changed on our benchmarks.

**Numbers.** "Bench" is the 11-case layout benchmark (`pnpm bench`, `docs/bench.md`). Crossings there are geometric:
`quality()` counts crossings between the routed edge segments. "5 seeds" is a wider check against overfitting to the
benchmark inputs. It totals 5 synthetic graphs per size (seeds *n*, 7, 13, 21, 99 of `synthetic()` in
`packages/bench/src/corpus.ts`). Times are from one development container. Compare them with each other only.

**Citations.** I only cite papers I am confident exist. Where I am unsure of a detail, the text says so.

## Background

The pipeline follows Sugiyama, Tagawa & Toda (1981, *Methods for visual understanding of hierarchical system
structures*, IEEE Trans. SMC 11(2)): cycle breaking, layering, crossing reduction by layer sweeps, coordinate
assignment, then routing. Layering uses network simplex, as in Gansner, Koutsofios, North & Vo (1993, *A technique for
drawing directed graphs*, IEEE TSE 19(3)). This work did not change layering.

What is known about the problem:

- Minimising crossings is NP-hard, even for two layers when one layer is fixed (Eades & Wormald 1994, *Edge
  crossings in drawings of bipartite graphs*, Algorithmica 11).
- In that one-sided setting, the median heuristic is a 3-approximation. The barycenter heuristic is an
  O(√n)-approximation; that bound is from the same paper, to the best of my recollection.
- Jünger & Mutzel (1997, *2-layer straightline crossing minimization: performance of exact and heuristic
  algorithms*, JGAA 1(1)) compared heuristics with exact branch and cut. With one layer fixed, barycenter combined with
  local improvement came close to optimal.
- There is no useful guarantee for the k-layer sweep that dgm (like dot, dagre and ELK) uses. Everything below is a
  heuristic, judged by measurement.

## 1. Channel track sifting (routing)

**What.** Edges are drawn orthogonally. A connector that changes x between two ranks makes a horizontal "jog" on a
track in the channel between them. Which track each jog gets decides whether two jogs cross 0, 1 or 2 times.

- The old code sorted the jogs with a pairwise rule: "a above b costs `cost(a,b)` crossings".
- That rule is not transitive, so the sort could produce orders that a simple local move improves.
- The new code takes the sorted list and runs sifting over it (`sift()` in `order.ts`). Each jog in turn moves to the
  slot with the fewest crossings in that channel, until no jog moves (at most 4 rounds).

**Source.**

- Sifting comes from Rudell (1993, *Dynamic variable ordering for ordered binary decision diagrams*, ICCAD).
- Matuszewski, Schönfeld & Molitor (1999, *Using sifting for k-layer straightline crossing minimization*, Graph
  Drawing 1999, LNCS 1731) applied it to crossing minimisation.
- Ordering jogs to minimise a sum of pairwise costs is an instance of the linear ordering problem, which is NP-hard in
  general. Grötschel, Jünger & Reinelt (1984, *A cutting plane algorithm for the linear ordering problem*, Operations
  Research 32) treat it exactly. I have not checked whether channels with this particular cost structure are easier.

**Guarantees.**

- A sifting move is accepted only if it strictly lowers the total cost, so the result is never worse than the sorted
  input.
- At convergence, no single jog can move to a better slot.
- Both properties are property-tested in `packages/layout/test/order.test.ts`.
- Cost: O(k²) per round for a channel with k jogs.

**How dgm differs.**

- The cost only counts jog-against-jog crossings in one channel. Crossings with straight vertical segments do not
  depend on track order, so they are left out.
- Tracks are then packed greedily in list order. Packing keeps the order of every overlapping pair, and only
  overlapping pairs can cross, so the packed result has exactly the cost the sifting minimised.

**Measured.** Added on its own, before any ordering change:

| case | crossings before | after |
|---|---:|---:|
| random-250 | 752 | 682 |
| random-500 | 2,625 | 2,368 |
| random-1000 | 9,048 | 8,186 |

On random-1000, jog crossings fell from 3,888 to 2,976 per layout. The pairwise lower bound, Σ min(cost(a,b),
cost(b,a)), is 2,950, so the sifted order is within 1% of it. Run time did not change measurably.

## 2. Transposition at every size

**What.** Transposition swaps adjacent vertices in a layer when the swap lowers the crossings with both neighbouring
layers. It runs after each sweep. dgm had switched it off above 2,500 layered vertices (real nodes plus dummies). It is
now on at every size.

**Source.** The "transpose" step of Gansner et al. (1993).

**Guarantees.**

- Each swap strictly lowers the local two-sided crossing count, so a pass terminates.
- The order only changes by adjacent swaps within a layer (tested: ordering only permutes vertices within their
  layer).

**Measured.**

| | crossings before | after |
|---|---:|---:|
| random-1000 | 8,186 | 7,505 |
| 5 seeds × 1,000 nodes | 39,153 | 37,591 |

Run time went up about 10 ms at 1,000 nodes.

## 3. Per-layer ("local") transposition inside the sweep

**What.**

- In the classic sweep, each layer is sorted by barycenter, and transposition runs over all layers once the sweep
  is done.
- In the local mode, each layer is transposed against both of its neighbours right after it is sorted. The next layer
  is then sorted against an order that is already locally optimal.

**Source.**

- This is the barycenter sweep with transposition of Gansner et al. (1993) and Sugiyama et al. (1981), with
  transposition moved into the sweep.
- Jünger & Mutzel (1997) found that layer-wise local improvement on top of barycenter helps a lot in the two-layer
  case. I do not know of a paper that names this exact interleaving for k layers, so treat it as dgm's own variant.

**Guarantees.** The same as for transposition. Every run keeps the best order it has seen, judged by the true crossing
count, so the result is never worse than its starting DFS order.

**How dgm decides.**

- With fewer than 1,000 layered vertices, dgm runs classic-forward, classic-reverse and local, and keeps the fewest
  crossings. Ties keep the earlier run.
- With 1,000 or more, it runs local only. On every seed tried at 250 nodes and above, local alone reached the same
  minimum.

**Measured** (crossings; time per layout):

| | before | after |
|---|---:|---:|
| random-1000 | 7,505 | 6,068 (ELK 7,687) |
| random-500 | 2,368 | 1,922 (ELK 2,647) |
| random-250 | 682 | 576 (ELK 833) |
| 5 seeds × 1,000 nodes | 37,591 | 30,585 (ELK 39,475) |
| 5 seeds × 500 nodes | 12,047 | 9,788 (ELK 13,277) |

- Local sweeps converge more slowly: about 27 sweeps against 13 on random-1000.
- Two allocation-free changes keep the time about where it was: the crossing counter (§5) and an insertion sort for
  the nearly sorted layers.
- **Side effect.** On large graphs, the local orders give wider drawings: the mean aspect ratio at 1,000 nodes went
  from 4.4 to 4.8. Mean scores are unchanged, because the crossing term of the score is already saturated at these
  sizes (see "Scoring" below).

## 4. Seeded random restarts, without timing

**What.**

- Graphs with fewer than 3,000 layered vertices get up to `min(20, ⌊3000 / L⌋)` extra runs.
- Each run starts from a DFS order whose roots and children are shuffled by a seeded PRNG (mulberry32 with a fixed
  seed), alternating classic and local sweeps.
- The best order wins.
- The old code decided on its one restart with `performance.now()`, so the same input could lay out differently on
  machines of different speed. The restart count now depends only on graph size, and the `budgetMs` option is gone.
- Small graphs are laid out twice, with two coordinate placements, and the better one is kept. Both now reuse one
  ordering, which pays for most of the restarts.

**Source.** Restarting local search from random starts is standard practice: ELK Layered's "thoroughness" option sets
the number of random restarts of its layer sweep. I am not citing a specific paper for it.

**Guarantees.**

- Deterministic for a given input (tested).
- Never worse than the runs without restarts, because a run only replaces the result on strictly fewer crossings.

**Measured:**

| case | before | after |
|---|---|---|
| signup | 1 crossing, score 87.8 (dagre 87.9 had won) | 0 crossings, score 92.1 |
| random-20 | 3 crossings, score 84.2 (ELK 87.3 had won) | 1 crossing, score 87.9 |
| random-50 | score 68.6 | score 71.1 (bends 106 → 85) |

Over 5 seeds, crossings fall from 17 to 13 at 20 nodes, from 167 to 135 at 50 nodes and from 612 to 537 at 100 nodes.

## 5. Crossing counter

**What.**

- `countCrossings()` counts the inversions between consecutive layers with a Fenwick (binary indexed) tree, in
  O(E log V) per layer pair.
- Each vertex's edges are queried before any of them is inserted. This is equivalent to inserting them in sorted
  order, but avoids allocating and sorting a list per vertex.

**Source.** Barth, Jünger & Mutzel (2004, *Simple and efficient bilayer cross counting*, JGAA 8(2)) count with an
accumulator tree in O(E log V_small). dgm's version is the same idea with a Fenwick tree.

**Invariant (proved and tested).** Edges (a1,b1) and (a2,b2) between adjacent layers cross exactly when
(pos a1 − pos a2)(pos b1 − pos b2) < 0. In other words, they form an inversion once the edges are sorted by their upper
end.

The counter visits upper vertices left to right. For each edge, it counts the edges already inserted whose lower end
is strictly to the right. Edges that share an upper vertex are never counted, because all of them are queried before
any is inserted. Edges that share a lower vertex are never counted, because "strictly" excludes them.

`order.test.ts` compares the counter with the naive O(E²) pair count on random layered multigraphs, including
parallel edges, and checks that the ordering step's reported count equals the naive count on its final layers.

## Tried and dropped

- **Vertex sifting after the sweeps** (Matuszewski et al. 1999, two-sided). As a post-pass it found no improving move
  at 500 nodes. At 1,000 nodes it removed 13 of 7,442 crossings and cost 25 ms. The sweep plus transposition already
  leaves orders that are stable under single-vertex moves. It might help as a sweep step in its own right; that is
  untested.
- **Always running both DFS directions at 1,000 nodes.** This removed 1.2% more crossings for about 40 ms. Not worth
  it next to the local mode.
- **More block-placement iterations,** to shorten edges on random-250 and up. Going from 8 to 100 iterations did not
  change edge length. The width comes from the rigid long-edge blocks, not from slow convergence.
- **QP placement instead of blocks above 150 nodes.** The QP placement halves edge length and aspect ratio. It
  doubles the bends and gives equal or lower scores, so blocks stay the default there.

## Scoring

The crossing term of `quality()` is `30 · (1 − e^(−crossings/E))`. At 250 nodes and above, crossings per edge are well
above 1, so the term is nearly saturated.

- Taking random-1000 from 9,048 to 6,068 crossings (−33%) moves its score only from 44.9 to 45.5.
- The headline "mean score" therefore barely shows progress on large graphs, and crossing counts should be read
  directly there.

The scoring code is unchanged. Any change would have to apply equally to every engine.

## Open

- Large graphs draw wide (aspect 4 to 5 at 500 and 1,000 nodes), because long edges are rigid vertical blocks. Brandes
  & Köpf (2001, *Fast and simple horizontal coordinate assignment*, Graph Drawing 2001) balance four alignments to
  limit this. A balanced or partly rigid block placement is the next lever for edge length (random-250: dgm 12.5
  against elk-tuned 6.6).
- Crossings counted after routing are 1 to 2% above the ordering's own count. The remaining gap comes from ports
  and one-bend routes, not from track order.
