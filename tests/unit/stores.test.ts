import { describe, it, expect, vi } from 'vitest';
import { writable, readable, derived, produce } from '../../src/stores';
import { effect } from '../../src/reactivity';

describe('writable', () => {
  it('set/get/reset', () => {
    const s = writable(0);
    expect(s.value).toBe(0);
    s.set(5);
    expect(s.value).toBe(5);
    s.update(n => n + 1);
    expect(s.value).toBe(6);
    s.reset();
    expect(s.value).toBe(0);
  });

  it('subscribe fires immediately and on change', () => {
    const s = writable('hello');
    const calls: string[] = [];
    const unsub = s.subscribe(v => calls.push(v));
    s.set('world');
    expect(calls).toEqual(['hello', 'world']);
    unsub();
    s.set('gone');
    expect(calls).toEqual(['hello', 'world']); // unsubscribed
  });

  it('works in effects', () => {
    const s = writable(0);
    const values: number[] = [];
    const stop = effect(() => { values.push(s.value); });
    s.set(1);
    s.set(2);
    expect(values).toEqual([0, 1, 2]);
    stop();
  });
});

describe('readable', () => {
  it('lazily starts producer on first read', () => {
    const started = vi.fn();
    const r = readable(0, (set) => {
      started();
      set(42);
    });
    expect(started).not.toHaveBeenCalled();
    expect(r.value).toBe(42);
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('subscribe starts and unsub stops', () => {
    const stop = vi.fn();
    const r = readable(0, (set) => {
      set(1);
      return stop;
    });
    const unsub = r.subscribe(() => {});
    expect(stop).not.toHaveBeenCalled();
    unsub();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe('derived', () => {
  it('derives from other stores', () => {
    const a = writable(2);
    const b = writable(3);
    const sum = derived([a, b], ([x, y]) => x + y);
    expect(sum.value).toBe(5);
    a.set(10);
    expect(sum.value).toBe(13);
  });

  it('subscribe is reactive', () => {
    const s = writable(1);
    const d = derived([s], ([v]) => v * 10);
    const calls: number[] = [];
    const unsub = d.subscribe(v => calls.push(v));
    expect(calls).toEqual([10]); // immediate call
    s.set(2);
    expect(calls).toEqual([10, 20]);
    s.set(3);
    expect(calls).toEqual([10, 20, 30]);
    unsub();
    s.set(4);
    expect(calls).toEqual([10, 20, 30]); // unsubscribed
  });
});

describe('produce', () => {
  it('deep clones and mutates', () => {
    const original = { a: { b: 1 }, c: [1, 2] };
    const result = produce<typeof original>(draft => {
      draft.a.b = 99;
      draft.c.push(3);
    })(original);
    expect(result.a.b).toBe(99);
    expect(result.c).toEqual([1, 2, 3]);
    // Original untouched
    expect(original.a.b).toBe(1);
    expect(original.c).toEqual([1, 2]);
  });

  it('handles arrays', () => {
    const original = [{ x: 1 }, { x: 2 }];
    const result = produce<typeof original>(draft => {
      draft[0].x = 99;
    })(original);
    expect(result[0].x).toBe(99);
    expect(original[0].x).toBe(1);
  });
});
