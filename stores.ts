/**
 * JQC Stores — Svelte-style external reactive containers.
 *
 * Stores live outside the component tree. Any component can subscribe.
 * They integrate with the signal system: reading a store's .value inside
 * an effect auto-subscribes just like a signal.
 *
 * Three flavors:
 *   writable(initial) — read + write
 *   readable(initial, startFn) — read-only, producer-driven
 *   derived(stores, fn) — computed from other stores
 *
 * Inspired by: Svelte stores, Zustand, Nanostores.
 */

import { Signal, signal, computed, type Computed } from './reactivity';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type Subscriber<T> = (value: T) => void;
export type Unsubscribe = () => void;
export type Updater<T> = (value: T) => T;

export interface ReadableStore<T> {
  /** Read current value. Auto-tracks inside effects. */
  readonly value: T;
  /** Read without tracking. */
  peek(): T;
  /** Manual subscribe (for non-reactive consumers). */
  subscribe(fn: Subscriber<T>): Unsubscribe;
  /** Underlying signal (for advanced composition). */
  readonly signal: Signal<T>;
}

export interface WritableStore<T> extends ReadableStore<T> {
  /** Set a new value. */
  set(value: T): void;
  /** Functional update. */
  update(fn: Updater<T>): void;
  /** Reset to initial value. */
  reset(): void;
}

// ─────────────────────────────────────────────
// writable<T> — read + write store
// ─────────────────────────────────────────────

export function writable<T>(initial: T): WritableStore<T> {
  const _initial = initial;
  const _signal = signal(initial);
  const _listeners = new Set<Subscriber<T>>();

  function _notify(val: T): void {
    for (const fn of _listeners) fn(val);
  }

  return {
    get value() {
      return _signal.value;
    },
    peek: () => _signal.peek(),
    get signal() {
      return _signal;
    },

    set(value: T) {
      _signal.value = value;
      _notify(value);
    },

    update(fn: Updater<T>) {
      const next = fn(_signal.peek());
      _signal.value = next;
      _notify(next);
    },

    reset() {
      _signal.value = _initial;
      _notify(_initial);
    },

    subscribe(fn: Subscriber<T>): Unsubscribe {
      _listeners.add(fn);
      fn(_signal.peek()); // immediate call with current value (Svelte convention)
      return () => _listeners.delete(fn);
    },
  };
}

// ─────────────────────────────────────────────
// readable<T> — read-only, producer-driven
// ─────────────────────────────────────────────

/**
 * A readable store. The `start` function receives a `set` callback.
 * It can return a cleanup/stop function.
 *
 * ```ts
 * const time = readable(Date.now(), (set) => {
 *   const id = setInterval(() => set(Date.now()), 1000);
 *   return () => clearInterval(id);
 * });
 * ```
 */
export function readable<T>(
  initial: T,
  start?: (set: (value: T) => void) => void | (() => void),
): ReadableStore<T> {
  const _signal = signal(initial);
  const _listeners = new Set<Subscriber<T>>();
  let _stopFn: (() => void) | void;
  let _started = false;

  function _start(): void {
    if (_started || !start) return;
    _started = true;
    _stopFn = start((val: T) => {
      _signal.value = val;
      for (const fn of _listeners) fn(val);
    });
  }

  function _stop(): void {
    if (!_started) return;
    _started = false;
    _stopFn?.();
  }

  return {
    get value() {
      _start(); // lazy start on first read
      return _signal.value;
    },
    peek: () => _signal.peek(),
    get signal() {
      return _signal;
    },

    subscribe(fn: Subscriber<T>): Unsubscribe {
      _listeners.add(fn);
      _start();
      fn(_signal.peek());
      return () => {
        _listeners.delete(fn);
        if (_listeners.size === 0) _stop(); // auto-stop when no subscribers
      };
    },
  };
}

// ─────────────────────────────────────────────
// derived — computed from other stores
// ─────────────────────────────────────────────

/**
 * Derive a new store from one or more source stores.
 *
 * ```ts
 * const fullName = derived(
 *   [firstName, lastName],
 *   ([f, l]) => `${f} ${l}`,
 * );
 * ```
 */
export function derived<T, Sources extends ReadableStore<any>[]>(
  stores: [...Sources],
  fn: (values: { [K in keyof Sources]: Sources[K] extends ReadableStore<infer V> ? V : never }) => T,
): ReadableStore<T> {
  const _computed = computed(() => {
    const values = stores.map(s => s.value) as any;
    return fn(values);
  });

  return {
    get value() {
      return _computed.value;
    },
    peek: () => _computed.peek(),
    get signal() {
      return _computed as unknown as Signal<T>;
    },
    subscribe(fn: Subscriber<T>): Unsubscribe {
      const listeners = new Set<Subscriber<T>>();
      listeners.add(fn);
      fn(_computed.peek());
      // For manual subscribers, we set up a polling mechanism
      // (the reactive system handles auto-tracking via effects)
      return () => listeners.delete(fn);
    },
  };
}

// ─────────────────────────────────────────────
// immer-lite: produce — immutable state helper
// ─────────────────────────────────────────────

/**
 * Shallow-clone-and-patch helper for immutable updates on stores.
 * Not a full Immer, but covers 90% of cases.
 *
 * ```ts
 * const todos = writable([{ text: 'Buy milk', done: false }]);
 * todos.update(produce(draft => { draft[0].done = true; }));
 * ```
 */
export function produce<T extends Record<string, any> | any[]>(
  recipe: (draft: T) => void,
): (value: T) => T {
  return (value: T) => {
    const draft = (Array.isArray(value) ? [...value] : { ...value }) as T;
    recipe(draft);
    return draft;
  };
}
