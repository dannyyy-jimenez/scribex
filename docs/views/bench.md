# Hierarchy benchmark

Node v24.22.3, d3-hierarchy 3.1.3. Median milliseconds over 25 runs after five warm-ups. Same ten groups, labels and weights for both engines. Both build their tree from in-memory data. dgm returns scene geometry, measured label decisions and titles. D3 returns geometry alone. The last timing includes parsing and SVG only for dgm. Differences under a millisecond can be noisy.

| View | Leaves | dgm layout | D3 layout | dgm source to SVG | Visible leaf names | SVG KiB |
|---|---:|---:|---:|---:|---:|---:|
| pack | 50 | 0.130 | 0.124 | 0.471 | 32/50 | 16.8 |
| treemap | 50 | 0.049 | 0.024 | 0.377 | 45/50 | 18.5 |
| sunburst | 50 | 0.046 | 0.016 | 0.489 | 22/50 | 26.6 |
| pack | 250 | 0.618 | 0.491 | 1.576 | 0/250 | 51.1 |
| treemap | 250 | 0.209 | 0.065 | 1.234 | 93/250 | 55.5 |
| sunburst | 250 | 0.349 | 0.071 | 1.744 | 0/250 | 97.3 |
| pack | 1000 | 2.956 | 1.178 | 7.492 | 0/1000 | 190.4 |
| treemap | 1000 | 0.990 | 0.206 | 5.151 | 5/1000 | 173.9 |
| sunburst | 1000 | 0.945 | 0.233 | 7.396 | 0/1000 | 369.7 |

The pack uses a bounded frontier and reserves room for captions. D3 uses its own circle packing algorithm. Treemaps use binary subdivision with group headers. Sunburst uses the angular partition and leaves a central hole. Geometry and padding policies differ. The visibility column counts names that fit without hover. Suppressed names remain in SVG titles. This is a fixed-canvas stress test, not a measure of human understanding.
