import { describe, it, expect, vi } from 'vitest';
import { signal } from '../../src/reactivity';
import { useEffect, useDebounce, useToggle, useReducer, usePrevious, useCounter } from '../../src/hooks';

describe('useEffect', () => {
  it('runs immediately like React useEffect', () => {
    const fn = vi.fn();
    const stop = useEffect(fn, []);
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('runs when deps change', () => {
    const count = signal(0);
    const calls: number[] = [];
    const stop = useEffect(() => {
      calls.push(count.value);
    }, [count]);
    expect(calls).toEqual([0]); // initial run
    count.value = 1;
    expect(calls).toEqual([0, 1]);
    count.value = 2;
    expect(calls).toEqual([0, 1, 2]);
    stop();
  });

  it('does NOT trigger on non-dep reads', () => {
    const a = signal(0);
    const b = signal(0);
    const fn = vi.fn(() => {
      // Read both, but only a is a dep
      a.value;
      b.value;
    });
    const stop = useEffect(fn, [a]);
    expect(fn).toHaveBeenCalledTimes(1);
    b.value = 99; // not a dep — should NOT trigger
    expect(fn).toHaveBeenCalledTimes(1);
    a.value = 1; // dep — should trigger
    expect(fn).toHaveBeenCalledTimes(2);
    stop();
  });

  it('runs cleanup before re-run and on dispose', () => {
    const s = signal(0);
    const cleanups: number[] = [];
    const stop = useEffect(() => {
      const v = s.value;
      return () => cleanups.push(v);
    }, [s]);
    s.value = 1;
    expect(cleanups).toEqual([0]); // cleaned up first run
    s.value = 2;
    expect(cleanups).toEqual([0, 1]);
    stop();
    expect(cleanups).toEqual([0, 1, 2]); // cleaned up on dispose
  });

  it('empty deps = run once, no re-runs', () => {
    const s = signal(0);
    const fn = vi.fn();
    const stop = useEffect(fn, []);
    expect(fn).toHaveBeenCalledTimes(1);
    s.value = 1;
    expect(fn).toHaveBeenCalledTimes(1); // no re-run
    stop();
  });
});

describe('useToggle', () => {
  it('toggles boolean', () => {
    const [val, toggle] = useToggle(false);
    expect(val.value).toBe(false);
    toggle();
    expect(val.value).toBe(true);
    toggle();
    expect(val.value).toBe(false);
  });
});

describe('useReducer', () => {
  it('dispatches actions', () => {
    const [state, dispatch] = useReducer(
      (s: { count: number }, a: { type: string }) => {
        switch (a.type) {
          case 'inc': return { count: s.count + 1 };
          case 'dec': return { count: s.count - 1 };
          default: return s;
        }
      },
      { count: 0 },
    );
    expect(state.value.count).toBe(0);
    dispatch({ type: 'inc' });
    expect(state.value.count).toBe(1);
    dispatch({ type: 'inc' });
    dispatch({ type: 'inc' });
    dispatch({ type: 'dec' });
    expect(state.value.count).toBe(2);
  });
});

describe('usePrevious', () => {
  it('tracks previous value', () => {
    const count = signal(0);
    const prev = usePrevious(count);
    expect(prev.value).toBe(undefined);
    count.value = 1;
    expect(prev.value).toBe(0);
    count.value = 5;
    expect(prev.value).toBe(1);
  });
});

describe('useCounter', () => {
  it('increments, decrements, resets', () => {
    const { count, inc, dec, reset, set } = useCounter(10);
    expect(count.value).toBe(10);
    inc();
    expect(count.value).toBe(11);
    inc(5);
    expect(count.value).toBe(16);
    dec(3);
    expect(count.value).toBe(13);
    set(100);
    expect(count.value).toBe(100);
    reset();
    expect(count.value).toBe(10);
  });
});
