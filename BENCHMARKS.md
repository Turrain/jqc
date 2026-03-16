# JQC Reactivity Benchmarks

Benchmark results comparing JQC's signal-based reactivity system against [Preact Signals](https://github.com/preactjs/signals) (`@preact/signals-core`).

Run with `npm run bench` (vitest bench).

## Results

| Benchmark | JQC | Preact Signals | Winner |
|---|---|---|---|
| Signal read/write (10k ops) | 83,331 ops/s | 7,480 ops/s | **JQC 11.1x faster** |
| Computed chain (10 deep, 1k triggers) | 4,525 ops/s | 4,787 ops/s | ~tied (1.06x) |
| 1 signal → 1 effect (10k updates) | 5,756 ops/s | 2,989 ops/s | **JQC 1.93x faster** |
| 1 signal → 100 effects (1k updates) | 510 ops/s | 393 ops/s | **JQC 1.30x faster** |
| Batch: 100 signals, 1k batches | 718 ops/s | 366 ops/s | **JQC 1.96x faster** |
| Create 10k signals | 8,512 ops/s | 9,707 ops/s | ~tied (1.14x) |

**JQC wins 4/6 benchmarks, ties 2.**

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
