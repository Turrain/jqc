import { bench, describe } from 'vitest';
import { signal as jqcSignal, effect as jqcEffect } from '../../src/reactivity';
import { fixedEffect, useEffect } from '../../src/hooks';

describe('1 dep, 10k updates', () => {
  bench('effect() — auto-track', () => {
    const s = jqcSignal(0);
    let sum = 0;
    const dispose = jqcEffect(() => { sum += s.value; });
    for (let i = 1; i <= 10_000; i++) s.value = i;
    dispose();
    return sum;
  });

  bench('fixedEffect() — fixed deps', () => {
    const s = jqcSignal(0);
    let sum = 0;
    const dispose = fixedEffect([s], () => { sum += s.value; });
    for (let i = 1; i <= 10_000; i++) s.value = i;
    dispose();
    return sum;
  });

  bench('useEffect() — React-compat', () => {
    const s = jqcSignal(0);
    let sum = 0;
    const dispose = useEffect(() => { sum += s.value; }, [s]);
    for (let i = 1; i <= 10_000; i++) s.value = i;
    dispose();
    return sum;
  });
});

describe('effect() vs useEffect() — 5 deps, read all, 10k updates on 1', () => {
  bench('effect() (auto-track)', () => {
    const a = jqcSignal(0);
    const b = jqcSignal(0);
    const c = jqcSignal(0);
    const d = jqcSignal(0);
    const e = jqcSignal(0);
    let sum = 0;
    const dispose = jqcEffect(() => {
      sum += a.value + b.value + c.value + d.value + e.value;
    });
    for (let i = 1; i <= 10_000; i++) a.value = i;
    dispose();
    return sum;
  });

  bench('useEffect([...5 deps]) (manual deps)', () => {
    const a = jqcSignal(0);
    const b = jqcSignal(0);
    const c = jqcSignal(0);
    const d = jqcSignal(0);
    const e = jqcSignal(0);
    let sum = 0;
    const dispose = useEffect(() => {
      sum += a.value + b.value + c.value + d.value + e.value;
    }, [a, b, c, d, e]);
    for (let i = 1; i <= 10_000; i++) a.value = i;
    dispose();
    return sum;
  });
});

describe('non-dep reads: effect tracks all vs useEffect ignores', () => {
  bench('effect() — reads 5, all tracked (triggers on any)', () => {
    const dep = jqcSignal(0);
    const noisyA = jqcSignal(0);
    const noisyB = jqcSignal(0);
    const noisyC = jqcSignal(0);
    const noisyD = jqcSignal(0);
    let runs = 0;
    const dispose = jqcEffect(() => {
      runs++;
      dep.value; noisyA.value; noisyB.value; noisyC.value; noisyD.value;
    });
    // Update noisy signals — effect re-runs even though we don't care
    for (let i = 0; i < 1_000; i++) {
      noisyA.value = i;
      noisyB.value = i;
      noisyC.value = i;
      noisyD.value = i;
    }
    dispose();
    return runs;
  });

  bench('useEffect([dep]) — reads 5, only dep tracked (ignores noise)', () => {
    const dep = jqcSignal(0);
    const noisyA = jqcSignal(0);
    const noisyB = jqcSignal(0);
    const noisyC = jqcSignal(0);
    const noisyD = jqcSignal(0);
    let runs = 0;
    const dispose = useEffect(() => {
      runs++;
      dep.value; noisyA.value; noisyB.value; noisyC.value; noisyD.value;
    }, [dep]);
    // Update noisy signals — useEffect does NOT re-run
    for (let i = 0; i < 1_000; i++) {
      noisyA.value = i;
      noisyB.value = i;
      noisyC.value = i;
      noisyD.value = i;
    }
    dispose();
    return runs;
  });
});
