import { describe, it, expect, vi } from 'vitest';
import { signal } from '../../src/reactivity';
import { useEffect } from '../../src/hooks';

describe('useEffect correctness (fixedEffect path)', () => {
  it('callback runs on every dep change', () => {
    const s = signal(0);
    const values: number[] = [];
    const stop = useEffect(() => { values.push(s.value); }, [s]);
    s.value = 1;
    s.value = 2;
    s.value = 3;
    expect(values).toEqual([0, 1, 2, 3]);
    stop();
  });

  it('callback does NOT run when non-dep changes', () => {
    const dep = signal(0);
    const noise = signal(0);
    const fn = vi.fn(() => { dep.value; noise.value; });
    const stop = useEffect(fn, [dep]);
    expect(fn).toHaveBeenCalledTimes(1);
    noise.value = 99;
    expect(fn).toHaveBeenCalledTimes(1); // not triggered
    dep.value = 1;
    expect(fn).toHaveBeenCalledTimes(2); // triggered
    stop();
  });

  it('stop() prevents further runs', () => {
    const s = signal(0);
    const fn = vi.fn(() => { s.value; });
    const stop = useEffect(fn, [s]);
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
    s.value = 1;
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('cleanup runs before each re-run', () => {
    const s = signal(0);
    const cleanups: number[] = [];
    const stop = useEffect(() => {
      const v = s.value;
      return () => cleanups.push(v);
    }, [s]);
    s.value = 1;
    expect(cleanups).toEqual([0]);
    s.value = 2;
    expect(cleanups).toEqual([0, 1]);
    stop();
    expect(cleanups).toEqual([0, 1, 2]);
  });

  it('reads correct value inside callback', () => {
    const a = signal(10);
    const b = signal(20);
    const sums: number[] = [];
    const stop = useEffect(() => {
      sums.push(a.value + b.value);
    }, [a]);
    expect(sums).toEqual([30]);
    a.value = 100;
    // b is still 20, a is 100
    expect(sums).toEqual([30, 120]);
    // b change should NOT trigger
    b.value = 999;
    expect(sums).toEqual([30, 120]);
    stop();
  });

  it('multiple deps all trigger', () => {
    const a = signal(0);
    const b = signal(0);
    const runs: number[] = [];
    const stop = useEffect(() => {
      runs.push(a.value + b.value);
    }, [a, b]);
    expect(runs).toEqual([0]);
    a.value = 1;
    expect(runs).toEqual([0, 1]);
    b.value = 10;
    expect(runs).toEqual([0, 1, 11]);
    stop();
  });
});
