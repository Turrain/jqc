/**
 * JQC Reactivity — Signal-based fine-grained reactivity.
 *
 * Optimized for: minimal allocation, fast propagation, lazy computed.
 *
 * Architecture:
 *   - Signals use arrays (not Sets) for subscribers — faster for small lists
 *   - Effects use epoch-based dep tracking — skip clear+re-add when deps unchanged
 *   - Computed is purely lazy (no internal effect) — version-based staleness
 */

// ─────────────────────────────────────────────
// Tracking context
// ─────────────────────────────────────────────

let _activeEffect: ReactiveEffect | null = null;
let _batchDepth = 0;
let _pendingHead: ReactiveEffect | null = null; // linked list for batch queue

// ─────────────────────────────────────────────
// Signal<T> — reactive primitive
// ─────────────────────────────────────────────

export class Signal<T> {
  _value: T;
  _subs: ReactiveEffect[] = [];
  _subsTail = 0; // actual length (avoids .length realloc)
  _version = 0;
  private _equals: (a: T, b: T) => boolean;

  constructor(value: T, equals?: (a: T, b: T) => boolean) {
    this._value = value;
    this._equals = equals ?? Object.is;
  }

  get value(): T {
    if (_activeEffect) _trackDep(this, _activeEffect);
    return this._value;
  }

  set value(next: T) {
    if (this._equals(this._value, next)) return;
    this._value = next;
    this._version++;
    _notify(this);
  }

  update(fn: (prev: T) => T): void {
    this.value = fn(this._value);
  }

  peek(): T {
    return this._value;
  }

  get subscriberCount(): number {
    return this._subsTail;
  }

  /** @internal */
  _removeSubscriber(effect: ReactiveEffect): void {
    const idx = this._subs.indexOf(effect);
    if (idx >= 0) {
      // Swap with last and shrink
      this._subsTail--;
      if (idx < this._subsTail) {
        this._subs[idx] = this._subs[this._subsTail];
      }
      this._subs[this._subsTail] = null!;
    }
  }
}

// Fast subscriber tracking
function _trackDep(sig: Signal<any>, eff: ReactiveEffect): void {
  const deps = eff._deps;
  const epochs = eff._depEpochs;
  const epoch = eff._epoch;

  // Search existing deps — if found, just update epoch stamp
  for (let i = eff._depsTail - 1; i >= 0; i--) {
    if (deps[i] === sig) {
      epochs[i] = epoch; // mark as seen this epoch
      return;
    }
  }

  // New dep — add to effect's dep list
  if (eff._depsTail >= deps.length) {
    deps.push(sig);
    epochs.push(epoch);
  } else {
    deps[eff._depsTail] = sig;
    epochs[eff._depsTail] = epoch;
  }
  eff._depsTail++;

  // Add effect to signal's subscriber list (only for genuinely new deps)
  if (sig._subsTail >= sig._subs.length) {
    sig._subs.push(eff);
  } else {
    sig._subs[sig._subsTail] = eff;
  }
  sig._subsTail++;
}

// Notification
function _notify(sig: Signal<any>): void {
  const len = sig._subsTail;
  if (len === 0) return;

  if (_batchDepth > 0) {
    for (let i = 0; i < len; i++) {
      const eff = sig._subs[i];
      if (!eff._queued) {
        eff._queued = true;
        eff._nextQueued = _pendingHead;
        _pendingHead = eff;
      }
    }
    return;
  }

  // Snapshot into stack-local — safe against re-entrant modification
  // Copy only the slice we need
  const snapshot = sig._subs.slice(0, len);
  for (let i = 0; i < len; i++) snapshot[i].run();
}

// ─────────────────────────────────────────────
// Computed<T> — lazy derived value (no internal effect)
// ─────────────────────────────────────────────

export class Computed<T> extends Signal<T> {
  private _fn: () => T;
  private _dirty = true;
  // The computed acts as its own "effect" for dep tracking
  private _trackEffect: ReactiveEffect;

  constructor(fn: () => T, equals?: (a: T, b: T) => boolean) {
    super(undefined as T, equals);
    this._fn = fn;
    // Lightweight effect just for tracking deps — never runs on its own
    this._trackEffect = new ReactiveEffect(() => {});
    this._trackEffect._isComputedTracker = true;
    this._trackEffect._computed = this;
  }

  override get value(): T {
    if (_activeEffect) _trackDep(this, _activeEffect);
    if (this._dirty) this._recompute();
    return this._value;
  }

  override set value(_: T) {
    throw new Error('Cannot set a computed signal directly');
  }

  override peek(): T {
    if (this._dirty) this._recompute();
    return this._value;
  }

  _markDirty(): void {
    if (this._dirty) return;
    this._dirty = true;
    this._version++;
    _notify(this);
  }

  private _recompute(): void {
    const prev = _activeEffect;
    _activeEffect = this._trackEffect;
    this._trackEffect._beginRun();
    try {
      this._value = this._fn();
    } finally {
      this._trackEffect._endRun();
      _activeEffect = prev;
    }
    this._dirty = false;
  }

  dispose(): void {
    this._trackEffect.dispose();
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

  // Dep tracking — epoch-based
  _deps: Signal<any>[] = [];
  _depEpochs: number[] = [];
  _depsTail = 0;
  _epoch = 0;

  // Batch queue (intrusive linked list)
  _queued = false;
  _nextQueued: ReactiveEffect | null = null;

  // Computed support
  _isComputedTracker = false;
  _computed: Computed<any> | null = null;

  // Compat: expose as Set-like for external code
  get dependencies(): { add: Function; clear: Function; size: number;[Symbol.iterator]: Function } {
    const self = this;
    return {
      get size() { return self._depsTail; },
      add(sig: Signal<any>) { _trackDep(sig, self); },
      clear() { self._clearDeps(); },
      *[Symbol.iterator]() { for (let i = 0; i < self._depsTail; i++) yield self._deps[i]; },
    };
  }

  constructor(fn: () => void | (() => void)) {
    this._fn = fn;
  }

  run(): void {
    if (!this._active || this._running) return;

    // Computed tracker effects → mark computed dirty instead
    if (this._isComputedTracker && this._computed) {
      this._computed._markDirty();
      return;
    }

    this._running = true;
    this.cleanup();

    const prev = _activeEffect;
    _activeEffect = this;
    this._beginRun();

    try {
      const result = this._fn();
      if (typeof result === 'function') {
        this._cleanupFn = result;
      }
    } finally {
      this._endRun();
      _activeEffect = prev;
      this._running = false;
    }
  }

  /** @internal — start a new tracking epoch */
  _beginRun(): void {
    this._epoch++;
    // Don't reset _depsTail — _trackDep searches existing deps by epoch
    // _endRun will compact and remove stale deps
  }

  /** @internal — end tracking, remove stale deps */
  _endRun(): void {
    // Remove deps that weren't seen this epoch
    const deps = this._deps;
    const epochs = this._depEpochs;
    const epoch = this._epoch;
    let writeIdx = 0;

    for (let i = 0; i < this._depsTail; i++) {
      if (epochs[i] === epoch) {
        // Keep this dep
        if (writeIdx !== i) {
          deps[writeIdx] = deps[i];
          epochs[writeIdx] = epochs[i];
        }
        writeIdx++;
      } else {
        // Stale dep — unsubscribe
        deps[i]._removeSubscriber(this);
      }
    }
    this._depsTail = writeIdx;
  }

  _clearDeps(): void {
    for (let i = 0; i < this._depsTail; i++) {
      this._deps[i]._removeSubscriber(this);
    }
    this._depsTail = 0;
  }

  cleanup(): void {
    this._cleanupFn?.();
    this._cleanupFn = null;
  }

  dispose(): void {
    this._active = false;
    this.cleanup();
    this._clearDeps();
    this._queued = false;
  }
}

// ─────────────────────────────────────────────
// Public API — factory functions
// ─────────────────────────────────────────────

export function signal<T>(value: T, equals?: (a: T, b: T) => boolean): Signal<T> {
  return new Signal(value, equals);
}

export function computed<T>(fn: () => T, equals?: (a: T, b: T) => boolean): Computed<T> {
  return new Computed(fn, equals);
}

export function effect(fn: () => void | (() => void)): () => void {
  const e = new ReactiveEffect(fn);
  e.run();
  return () => e.dispose();
}

export function batch(fn: () => void): void {
  _batchDepth++;
  try {
    fn();
  } finally {
    _batchDepth--;
    if (_batchDepth === 0) {
      let eff = _pendingHead;
      _pendingHead = null;
      while (eff) {
        const next = eff._nextQueued;
        eff._queued = false;
        eff._nextQueued = null;
        eff.run();
        eff = next;
      }
    }
  }
}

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
// nextTick()
// ─────────────────────────────────────────────

let _tickPromise: Promise<void> | null = null;

export function nextTick(): Promise<void> {
  if (!_tickPromise) {
    _tickPromise = new Promise<void>(resolve => {
      queueMicrotask(() => { resolve(); _tickPromise = null; });
    });
  }
  return _tickPromise;
}

// ─────────────────────────────────────────────
// watch()
// ─────────────────────────────────────────────

export interface WatchOptions {
  immediate?: boolean;
  once?: boolean;
}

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

  let oldValues: any[] = getValues().map(v => v);
  let initialized = false;
  let disposed = false;

  const dispose = effect(() => {
    const newValues = getValues();

    if (!initialized) {
      initialized = true;
      if (options?.immediate) {
        callback(isMulti ? newValues : newValues[0], isMulti ? oldValues : oldValues[0]);
        if (options?.once) queueMicrotask(() => stop());
      }
      oldValues = newValues.map(v => v);
      return;
    }

    const changed = newValues.some((v, i) => !Object.is(v, oldValues[i]));
    if (!changed) return;

    const prevValues = oldValues;
    oldValues = newValues.map(v => v);
    callback(isMulti ? newValues : newValues[0], isMulti ? prevValues : prevValues[0]);
    if (options?.once) queueMicrotask(() => stop());
  });

  function stop() {
    if (!disposed) { disposed = true; dispose(); }
  }
  return stop;
}
