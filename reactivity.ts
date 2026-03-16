/**
 * JQC Reactivity — Signal-based fine-grained reactivity.
 *
 * Inspired by: Solid.js signals, Preact Signals, Vue 3 reactivity core.
 *
 * Core idea: instead of "change state → re-render everything",
 * we do "change signal → only the effects that read it re-run."
 * Combined with jQuery selectors, this gives us surgical DOM updates
 * without a virtual DOM.
 *
 * ```ts
 * const count = signal(0);
 * effect(() => {
 *   $('.count').text(count.value);  // re-runs ONLY when count changes
 * });
 * count.value = 5;  // ← triggers the effect above, nothing else
 * ```
 */

// ─────────────────────────────────────────────
// Tracking context
// ─────────────────────────────────────────────

let _activeEffect: ReactiveEffect | null = null;
let _batchDepth = 0;
const _pendingEffects = new Set<ReactiveEffect>();
// Reusable buffer for _notify snapshots (avoids allocation per signal write)
const _snapshotBuf: ReactiveEffect[] = new Array(32);

// ─────────────────────────────────────────────
// Signal<T> — reactive primitive
// ─────────────────────────────────────────────

export class Signal<T> {
  private _value: T;
  private _subscribers = new Set<ReactiveEffect>();
  private _equals: (a: T, b: T) => boolean;

  constructor(value: T, equals?: (a: T, b: T) => boolean) {
    this._value = value;
    this._equals = equals ?? Object.is;
  }

  /** Read value. If inside an effect, auto-subscribes. */
  get value(): T {
    if (_activeEffect) {
      this._subscribers.add(_activeEffect);
      _activeEffect.dependencies.add(this);
    }
    return this._value;
  }

  /** Write value. Notifies subscribers if changed. */
  set value(next: T) {
    if (this._equals(this._value, next)) return;
    this._value = next;
    this._notify();
  }

  /** Functional update — like React's setState(prev => ...) */
  update(fn: (prev: T) => T): void {
    this.value = fn(this._value);
  }

  /** Read without subscribing (useful for one-off reads in event handlers) */
  peek(): T {
    return this._value;
  }

  /** Number of active subscribers (useful for debugging) */
  get subscriberCount(): number {
    return this._subscribers.size;
  }

  /** @internal */
  _removeSubscriber(effect: ReactiveEffect): void {
    this._subscribers.delete(effect);
  }

  private _notify(): void {
    if (this._subscribers.size === 0) return;
    if (_batchDepth > 0) {
      // Batching — just queue, no snapshot needed
      for (const sub of this._subscribers) _pendingEffects.add(sub);
      return;
    }
    // Snapshot into reusable array to avoid allocation when possible
    // (Set iteration + re-add during run() causes infinite loops without snapshot)
    const subs = _snapshotBuf.length >= this._subscribers.size ? _snapshotBuf : new Array(this._subscribers.size);
    let i = 0;
    for (const sub of this._subscribers) subs[i++] = sub;
    for (let j = 0; j < i; j++) subs[j].run();
  }
}

// ─────────────────────────────────────────────
// Computed<T> — derived reactive value (memoized)
// ─────────────────────────────────────────────

export class Computed<T> extends Signal<T> {
  private _fn: () => T;
  private _dirty = true;
  private _effect: ReactiveEffect;

  constructor(fn: () => T, equals?: (a: T, b: T) => boolean) {
    super(undefined as T, equals);
    this._fn = fn;

    // Internal effect that marks us dirty when deps change
    this._effect = new ReactiveEffect(() => {
      this._dirty = true;
      // Propagate to OUR subscribers
      (this as any)._notify();
    });
  }

  override get value(): T {
    // Auto-track if inside another effect
    if (_activeEffect) {
      (this as any)._subscribers.add(_activeEffect);
      _activeEffect.dependencies.add(this as any);
    }

    if (this._dirty) {
      const prev = _activeEffect;
      _activeEffect = this._effect;
      this._effect.cleanup();
      try {
        (this as any)._value = this._fn();
      } finally {
        _activeEffect = prev;
      }
      this._dirty = false;
    }
    return (this as any)._value;
  }

  override set value(_: T) {
    throw new Error('Cannot set a computed signal directly');
  }

  override peek(): T {
    if (this._dirty) {
      // Re-compute without tracking
      (this as any)._value = this._fn();
      this._dirty = false;
    }
    return (this as any)._value;
  }

  dispose(): void {
    this._effect.dispose();
  }
}

// ─────────────────────────────────────────────
// ReactiveEffect — side effect with auto-tracking
// ─────────────────────────────────────────────

export class ReactiveEffect {
  private _fn: () => void | (() => void);
  private _cleanupFn: (() => void) | null = null;
  private _active = true;
  private _running = false;
  dependencies = new Set<Signal<any>>();

  constructor(fn: () => void | (() => void)) {
    this._fn = fn;
  }

  run(): void {
    if (!this._active || this._running) return;
    this._running = true;
    this.cleanup();

    const prev = _activeEffect;
    _activeEffect = this;
    // Clear old deps so we re-track fresh
    for (const dep of this.dependencies) dep._removeSubscriber(this);
    this.dependencies.clear();

    try {
      const result = this._fn();
      // If the effect returns a function, treat it as cleanup (React useEffect style)
      if (typeof result === 'function') {
        this._cleanupFn = result;
      }
    } finally {
      _activeEffect = prev;
      this._running = false;
    }
  }

  cleanup(): void {
    this._cleanupFn?.();
    this._cleanupFn = null;
  }

  dispose(): void {
    this._active = false;
    this.cleanup();
    for (const dep of this.dependencies) dep._removeSubscriber(this);
    this.dependencies.clear();
  }
}

// ─────────────────────────────────────────────
// Public API — factory functions
// ─────────────────────────────────────────────

/** Create a reactive signal */
export function signal<T>(value: T, equals?: (a: T, b: T) => boolean): Signal<T> {
  return new Signal(value, equals);
}

/** Create a computed (derived) signal */
export function computed<T>(fn: () => T, equals?: (a: T, b: T) => boolean): Computed<T> {
  return new Computed(fn, equals);
}

/**
 * Create a reactive effect.
 * The function runs immediately, then re-runs whenever any signal it read changes.
 * Optionally return a cleanup function (runs before each re-execution and on dispose).
 *
 * ```ts
 * const stop = effect(() => {
 *   console.log(count.value);
 *   return () => console.log('cleaning up');
 * });
 * stop(); // dispose
 * ```
 */
export function effect(fn: () => void | (() => void)): () => void {
  const e = new ReactiveEffect(fn);
  e.run();
  return () => e.dispose();
}

/**
 * Batch multiple signal updates — effects run once after the batch completes.
 *
 * ```ts
 * batch(() => {
 *   firstName.value = 'John';
 *   lastName.value = 'Doe';
 * }); // effects depending on either run ONCE here, not twice
 * ```
 */
export function batch(fn: () => void): void {
  _batchDepth++;
  try {
    fn();
  } finally {
    _batchDepth--;
    if (_batchDepth === 0) {
      const pending = [..._pendingEffects];
      _pendingEffects.clear();
      for (const e of pending) e.run();
    }
  }
}

/**
 * Run a function without tracking signal reads.
 * Useful inside effects when you need to read a signal without subscribing.
 *
 * ```ts
 * effect(() => {
 *   const a = count.value;        // tracked
 *   const b = untracked(() => other.value);  // NOT tracked
 * });
 * ```
 */
export function untracked<T>(fn: () => T): T {
  const prev = _activeEffect;
  _activeEffect = null;
  try {
    return fn();
  } finally {
    _activeEffect = prev;
  }
}

// ─────────────────────────────────────────────
// nextTick() — Wait for DOM updates
// ─────────────────────────────────────────────

let _tickPromise: Promise<void> | null = null;

/**
 * Returns a promise that resolves after all pending effects have flushed
 * and the microtask queue has drained.
 *
 * ```ts
 * count.value = 5;
 * await nextTick();
 * // DOM is now updated
 * ```
 */
export function nextTick(): Promise<void> {
  if (!_tickPromise) {
    _tickPromise = new Promise<void>(resolve => {
      queueMicrotask(() => {
        resolve();
        _tickPromise = null;
      });
    });
  }
  return _tickPromise;
}

// ─────────────────────────────────────────────
// watch() — Vue-style explicit watcher
// ─────────────────────────────────────────────

export interface WatchOptions {
  /** Fire callback immediately on creation (default: false) */
  immediate?: boolean;
  /** Auto-stop after first trigger (default: false) */
  once?: boolean;
}

/**
 * Watch one or more reactive sources and run a callback when they change.
 * Unlike `effect()`, provides old and new values and is lazy by default.
 *
 * ```ts
 * // Watch a single signal
 * const stop = watch(count, (newVal, oldVal) => {
 *   console.log(`Changed from ${oldVal} to ${newVal}`);
 * });
 *
 * // Watch a getter
 * watch(() => user.value.name, (name, prevName) => { ... });
 *
 * // Watch multiple sources
 * watch([firstName, lastName], ([f, l], [prevF, prevL]) => { ... });
 *
 * // Options
 * watch(count, callback, { immediate: true, once: true });
 * ```
 */
export function watch<T>(
  source: Signal<T> | (() => T),
  callback: (newVal: T, oldVal: T | undefined) => void,
  options?: WatchOptions,
): () => void;
export function watch(
  source: Array<Signal<any> | (() => any)>,
  callback: (newVal: any[], oldVal: any[]) => void,
  options?: WatchOptions,
): () => void;
export function watch(
  source: Signal<any> | (() => any) | Array<Signal<any> | (() => any)>,
  callback: (newVal: any, oldVal: any) => void,
  options?: WatchOptions,
): () => void {
  const isMulti = Array.isArray(source);
  const sources = isMulti ? source : [source];

  const getValues = (): any[] => sources.map(s =>
    s instanceof Signal ? s.value : (s as () => any)()
  );

  let oldValues: any[] = getValues().map(v => v); // initial snapshot
  let initialized = false;
  let disposed = false;

  const dispose = effect(() => {
    const newValues = getValues();

    if (!initialized) {
      initialized = true;
      if (options?.immediate) {
        const newArg = isMulti ? newValues : newValues[0];
        const oldArg = isMulti ? oldValues : oldValues[0];
        callback(newArg, oldArg);
        if (options?.once) {
          queueMicrotask(() => stop());
        }
      }
      oldValues = newValues.map(v => v);
      return;
    }

    // Check if any value actually changed
    const changed = newValues.some((v, i) => !Object.is(v, oldValues[i]));
    if (!changed) return;

    const prevValues = oldValues;
    oldValues = newValues.map(v => v);

    const newArg = isMulti ? newValues : newValues[0];
    const oldArg = isMulti ? prevValues : prevValues[0];
    callback(newArg, oldArg);

    if (options?.once) {
      queueMicrotask(() => stop());
    }
  });

  function stop() {
    if (!disposed) {
      disposed = true;
      dispose();
    }
  }

  return stop;
}
