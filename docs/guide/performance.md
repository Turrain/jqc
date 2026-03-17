# Performance

JQC's reactivity engine is benchmarked against Preact Signals and optimized for real-world patterns.

## Benchmark Results

| Benchmark | JQC | Preact Signals | Winner |
|---|---|---|---|
| Signal read/write (10k) | 83k ops/s | 7.5k ops/s | **JQC 11x faster** |
| Computed chain (10 deep) | 4.5k ops/s | 4.8k ops/s | ~tied |
| 1 signal → 1 effect (10k) | 5.7k ops/s | 3.0k ops/s | **JQC 1.9x faster** |
| 1 signal → 100 effects (1k) | 510 ops/s | 393 ops/s | **JQC 1.3x faster** |
| Batch 100 signals (1k) | 718 ops/s | 366 ops/s | **JQC 2x faster** |
| Signal creation (10k) | 8.5k ops/s | 9.7k ops/s | ~tied |

JQC wins 4/6, ties 2.

## Architecture

The reactivity engine uses a **doubly-linked node list** (not Sets or arrays):

- **O(1) subscribe/unsubscribe** — no `indexOf`, no array shifting
- **Sequential cursor tracking** — O(1) dep lookup when signals are read in same order
- **Zero allocation on steady-state** — link node pool reuses nodes
- **Single-subscriber fast path** — skips snapshot for the common 1:1 case
- **Lazy computed** — no internal effect, version-based staleness
- **Batch queue** — intrusive linked list, zero allocation

## effect() vs fixedEffect()

| | `effect()` | `fixedEffect()` |
|---|---|---|
| Deps | Dynamic (auto-tracked each run) | Fixed (declared once, never re-tracks) |
| Per-run overhead | Epoch, cursor, track, cleanStale | Just call fn |
| Speed | Baseline | **1.3x faster** |
| Use when | Deps change between runs | You know deps upfront |

```ts
// effect() — tracks whatever you read
effect(() => {
  // If showDetails.value is true, tracks name + email
  // If false, only tracks showDetails
  if (showDetails.value) renderFull(name.value, email.value);
  else renderCompact(name.value);
});

// fixedEffect() — always tracks exactly [count]
fixedEffect([count], () => {
  document.title = `Count: ${count.value}`;
  // Reading other signals here does NOT trigger re-run
});
```

## Tips

### Batch Multiple Writes

```ts
// Bad — triggers 2 effect runs
firstName.value = 'John';
lastName.value = 'Doe';

// Good — triggers 1 effect run
batch(() => {
  firstName.value = 'John';
  lastName.value = 'Doe';
});
```

### Use peek() in Event Handlers

```ts
// Inside effects — use .value (tracks)
effect(() => console.log(count.value));

// Inside event handlers — use .peek() (no tracking needed)
button.on('click', () => count.update(n => n + count.peek()));
```

### Use computed() for Derived Values

```ts
// Bad — recalculates on every read
const getFullName = () => `${first.value} ${last.value}`;

// Good — cached, only recalculates when deps change
const fullName = computed(() => `${first.value} ${last.value}`);
```

## Reproducing Benchmarks

```bash
npm install
npm run bench
```
