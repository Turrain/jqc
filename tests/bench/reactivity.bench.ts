import { bench, describe } from 'vitest';
import { signal as jqcSignal, computed as jqcComputed, effect as jqcEffect, batch as jqcBatch } from '../../src/reactivity';
import { signal as preactSignal, computed as preactComputed, effect as preactEffect, batch as preactBatch } from '@preact/signals-core';

// ── Signal create + read + write ──

describe('signal: create + write + read (10k ops)', () => {
  bench('JQC', () => {
    const s = jqcSignal(0);
    for (let i = 0; i < 10_000; i++) {
      s.value = i;
    }
    return s.value;
  });

  bench('Preact Signals', () => {
    const s = preactSignal(0);
    for (let i = 0; i < 10_000; i++) {
      s.value = i;
    }
    return s.value;
  });
});

// ── Computed chain ──

describe('computed: chain of 10 computeds, trigger from root (1k ops)', () => {
  bench('JQC', () => {
    const root = jqcSignal(0);
    let prev: any = root;
    for (let i = 0; i < 10; i++) {
      const dep = prev;
      prev = jqcComputed(() => dep.value + 1);
    }
    const tail = prev;
    for (let i = 0; i < 1_000; i++) {
      root.value = i;
      tail.value; // force recompute
    }
  });

  bench('Preact Signals', () => {
    const root = preactSignal(0);
    let prev: any = root;
    for (let i = 0; i < 10; i++) {
      const dep = prev;
      prev = preactComputed(() => dep.value + 1);
    }
    const tail = prev;
    for (let i = 0; i < 1_000; i++) {
      root.value = i;
      tail.value;
    }
  });
});

// ── Effect: single signal, single effect ──

describe('effect: 1 signal → 1 effect (10k updates)', () => {
  bench('JQC', () => {
    const s = jqcSignal(0);
    let sum = 0;
    const dispose = jqcEffect(() => { sum += s.value; });
    for (let i = 1; i <= 10_000; i++) {
      s.value = i;
    }
    dispose();
    return sum;
  });

  bench('Preact Signals', () => {
    const s = preactSignal(0);
    let sum = 0;
    const dispose = preactEffect(() => { sum += s.value; });
    for (let i = 1; i <= 10_000; i++) {
      s.value = i;
    }
    dispose();
    return sum;
  });
});

// ── Effect: fan-out (1 signal → 100 effects) ──

describe('effect: 1 signal → 100 effects (1k updates)', () => {
  bench('JQC', () => {
    const s = jqcSignal(0);
    const disposers: Array<() => void> = [];
    for (let i = 0; i < 100; i++) {
      disposers.push(jqcEffect(() => { s.value; }));
    }
    for (let i = 1; i <= 1_000; i++) {
      s.value = i;
    }
    for (const d of disposers) d();
  });

  bench('Preact Signals', () => {
    const s = preactSignal(0);
    const disposers: Array<() => void> = [];
    for (let i = 0; i < 100; i++) {
      disposers.push(preactEffect(() => { s.value; }));
    }
    for (let i = 1; i <= 1_000; i++) {
      s.value = i;
    }
    for (const d of disposers) d();
  });
});

// ── Batch: 100 writes, effects run once ──

describe('batch: 100 signal writes, effects flush once (1k batches)', () => {
  bench('JQC', () => {
    const signals = Array.from({ length: 100 }, (_, i) => jqcSignal(i));
    let sum = 0;
    const dispose = jqcEffect(() => {
      sum = 0;
      for (const s of signals) sum += s.value;
    });
    for (let b = 0; b < 1_000; b++) {
      jqcBatch(() => {
        for (let i = 0; i < 100; i++) signals[i].value = b * 100 + i;
      });
    }
    dispose();
    return sum;
  });

  bench('Preact Signals', () => {
    const signals = Array.from({ length: 100 }, (_, i) => preactSignal(i));
    let sum = 0;
    const dispose = preactEffect(() => {
      sum = 0;
      for (const s of signals) sum += s.value;
    });
    for (let b = 0; b < 1_000; b++) {
      preactBatch(() => {
        for (let i = 0; i < 100; i++) signals[i].value = b * 100 + i;
      });
    }
    dispose();
    return sum;
  });
});

// ── Memory: create 10k signals ──

describe('memory: create 10k signals', () => {
  bench('JQC', () => {
    const arr: any[] = [];
    for (let i = 0; i < 10_000; i++) arr.push(jqcSignal(i));
    return arr.length;
  });

  bench('Preact Signals', () => {
    const arr: any[] = [];
    for (let i = 0; i < 10_000; i++) arr.push(preactSignal(i));
    return arr.length;
  });
});
