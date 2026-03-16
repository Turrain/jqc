import { describe, it, expect, vi } from 'vitest';
import { signal, computed, effect, batch, untracked, watch, nextTick } from '../../src/reactivity';

describe('Signal', () => {
  it('reads and writes values', () => {
    const s = signal(0);
    expect(s.value).toBe(0);
    s.value = 5;
    expect(s.value).toBe(5);
  });

  it('update() applies a function', () => {
    const s = signal(10);
    s.update(n => n + 5);
    expect(s.value).toBe(15);
  });

  it('peek() reads without tracking', () => {
    const s = signal(1);
    const fn = vi.fn();
    effect(() => {
      s.peek(); // should NOT track
      fn();
    });
    expect(fn).toHaveBeenCalledTimes(1);
    s.value = 2;
    expect(fn).toHaveBeenCalledTimes(1); // should NOT re-run
  });

  it('skips notification when value is the same (Object.is)', () => {
    const s = signal(5);
    const fn = vi.fn();
    effect(() => { s.value; fn(); });
    expect(fn).toHaveBeenCalledTimes(1);
    s.value = 5; // same value
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('supports custom equality', () => {
    const s = signal({ x: 1 }, (a, b) => a.x === b.x);
    const fn = vi.fn();
    effect(() => { s.value; fn(); });
    expect(fn).toHaveBeenCalledTimes(1);
    s.value = { x: 1 }; // equal by custom comparator
    expect(fn).toHaveBeenCalledTimes(1);
    s.value = { x: 2 };
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('Computed', () => {
  it('derives value lazily', () => {
    const a = signal(2);
    const b = signal(3);
    const sum = computed(() => a.value + b.value);
    expect(sum.value).toBe(5);
    a.value = 10;
    expect(sum.value).toBe(13);
  });

  it('caches until deps change', () => {
    const s = signal(1);
    const fn = vi.fn(() => s.value * 2);
    const c = computed(fn);
    c.value; c.value; c.value;
    expect(fn).toHaveBeenCalledTimes(1); // only computed once
  });

  it('throws on direct set', () => {
    const c = computed(() => 1);
    expect(() => { (c as any).value = 2; }).toThrow();
  });

  it('chains computeds', () => {
    const a = signal(1);
    const b = computed(() => a.value * 2);
    const c = computed(() => b.value + 10);
    expect(c.value).toBe(12);
    a.value = 5;
    expect(c.value).toBe(20);
  });
});

describe('effect', () => {
  it('runs immediately and re-runs on dep change', () => {
    const s = signal(0);
    const values: number[] = [];
    effect(() => { values.push(s.value); });
    s.value = 1;
    s.value = 2;
    expect(values).toEqual([0, 1, 2]);
  });

  it('returns a dispose function', () => {
    const s = signal(0);
    const fn = vi.fn();
    const stop = effect(() => { s.value; fn(); });
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
    s.value = 1;
    expect(fn).toHaveBeenCalledTimes(1); // not called after dispose
  });

  it('runs cleanup before re-run and on dispose', () => {
    const s = signal(0);
    const cleanups: number[] = [];
    const stop = effect(() => {
      const v = s.value;
      return () => cleanups.push(v);
    });
    s.value = 1;
    expect(cleanups).toEqual([0]); // cleaned up the first run
    stop();
    expect(cleanups).toEqual([0, 1]); // cleaned up the second run
  });

  it('only tracks signals read in latest run', () => {
    const a = signal(true);
    const b = signal(1);
    const c = signal(2);
    const fn = vi.fn();
    effect(() => {
      fn();
      if (a.value) { b.value; } else { c.value; }
    });
    expect(fn).toHaveBeenCalledTimes(1);
    c.value = 99; // not tracked since a=true → reads b
    expect(fn).toHaveBeenCalledTimes(1);
    a.value = false; // now tracks c
    expect(fn).toHaveBeenCalledTimes(2);
    b.value = 99; // no longer tracked
    expect(fn).toHaveBeenCalledTimes(2);
    c.value = 100; // now tracked
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('batch', () => {
  it('defers effects until batch completes', () => {
    const a = signal(0);
    const b = signal(0);
    const fn = vi.fn();
    effect(() => { a.value; b.value; fn(); });
    expect(fn).toHaveBeenCalledTimes(1);
    batch(() => {
      a.value = 1;
      b.value = 2;
    });
    expect(fn).toHaveBeenCalledTimes(2); // once for initial, once for batch
  });
});

describe('untracked', () => {
  it('reads without subscribing', () => {
    const a = signal(1);
    const b = signal(2);
    const fn = vi.fn();
    effect(() => {
      a.value; // tracked
      untracked(() => b.value); // NOT tracked
      fn();
    });
    expect(fn).toHaveBeenCalledTimes(1);
    b.value = 99;
    expect(fn).toHaveBeenCalledTimes(1); // b not tracked
    a.value = 99;
    expect(fn).toHaveBeenCalledTimes(2); // a is tracked
  });
});

describe('watch', () => {
  it('calls back with new and old values', () => {
    const s = signal(0);
    const calls: [number, number | undefined][] = [];
    watch(s, (n, o) => calls.push([n, o]));
    s.value = 1;
    s.value = 5;
    expect(calls).toEqual([[1, 0], [5, 1]]);
  });

  it('supports immediate option', () => {
    const s = signal(42);
    const calls: number[] = [];
    watch(s, (n) => calls.push(n), { immediate: true });
    expect(calls).toEqual([42]);
  });

  it('supports once option', async () => {
    const s = signal(0);
    const calls: number[] = [];
    watch(s, (n) => calls.push(n), { once: true });
    s.value = 1;
    // once disposes via queueMicrotask — wait for it
    await new Promise(r => setTimeout(r, 10));
    s.value = 2;
    s.value = 3;
    expect(calls).toEqual([1]); // only fired once
  });

  it('watches multiple sources', () => {
    const a = signal('A');
    const b = signal('B');
    const calls: [string[], string[]][] = [];
    watch([a, b], (n, o) => calls.push([n, o]));
    a.value = 'X';
    expect(calls).toEqual([[['X', 'B'], ['A', 'B']]]);
  });

  it('returns a stop function', () => {
    const s = signal(0);
    const fn = vi.fn();
    const stop = watch(s, fn);
    s.value = 1;
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
    s.value = 2;
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('nextTick', () => {
  it('resolves after microtask', async () => {
    const s = signal(0);
    s.value = 1;
    await nextTick();
    expect(s.value).toBe(1);
  });
});
