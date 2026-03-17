# JQC Reactivity Benchmarks

Benchmark results comparing JQC's signal-based reactivity system against [Preact Signals](https://github.com/preactjs/signals) (`@preact/signals-core`).

Run with `npm run bench` (vitest bench).

## Results — JQC vs Preact Signals

| Benchmark | JQC | Preact Signals | Winner |
|---|---|---|---|
| Signal read/write (10k ops) | 82,506 ops/s | 7,610 ops/s | **JQC 10.8x faster** |
| Computed chain (10 deep, 1k triggers) | 4,540 ops/s | 4,944 ops/s | ~tied (1.09x) |
| 1 signal → 1 effect (10k updates) | 6,611 ops/s | 3,043 ops/s | **JQC 2.17x faster** |
| 1 signal → 100 effects (1k updates) | 572 ops/s | 405 ops/s | **JQC 1.41x faster** |
| Batch: 100 signals, 1k batches | 747 ops/s | 375 ops/s | **JQC 1.99x faster** |
| Create 10k signals | 9,077 ops/s | 10,436 ops/s | ~tied (1.15x) |

**JQC wins 4/6 benchmarks, ties 2.**

## Results — Hook Variants

Comparing JQC's three effect styles: auto-tracking `effect()`, fixed-dep `fixedEffect()`, and React-compat `useEffect()`.

| Benchmark | effect() | fixedEffect() | useEffect() | Fastest |
|---|---|---|---|---|
| 1 dep, 10k updates | 7,270 ops/s | 9,237 ops/s | 8,664 ops/s | **fixedEffect 1.27x** |
| 5 deps, 10k updates on 1 | 2,196 ops/s | — | 5,008 ops/s | **useEffect 2.28x** |
| Non-dep reads (noise filtering) | 5,820 ops/s | — | 61,166 ops/s | **useEffect 10.5x** |

`useEffect` with explicit deps avoids re-running when unrelated signals change — up to 10x faster in noisy scenarios. Use `effect()` when all reads are intentional deps; use `useEffect([...deps])` when you read signals you don't want to track.

## Architecture

JQC's reactivity uses a **doubly-linked node list** connecting signals to effects:

- **O(1) subscribe/unsubscribe** — no `indexOf`, no array shifting
- **Sequential cursor tracking** — O(1) dep lookup when signals are read in the same order (99% of cases)
- **Zero allocation on steady-state** — link node pool reuses nodes across runs
- **Single-subscriber fast path** — skips snapshot for the common 1:1 case
- **Lazy computed** — no internal effect, version-based staleness
- **Intrusive linked list batch queue** — zero allocation per batch

## Reproducing

```bash
npm install
npm run bench
```

Environment: Node.js v25, vitest v4, Linux x86_64.
