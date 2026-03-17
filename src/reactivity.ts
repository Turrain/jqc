/**
 * JQC Reactivity — Signal-based fine-grained reactivity.
 *
 * Architecture (v3 — optimized):
 *   - Doubly-linked node list between signals and effects (O(1) add/remove)
 *   - No arrays, no Sets, no allocation on steady-state updates
 *   - Computed is purely lazy with version-based staleness
 *   - Batch uses intrusive linked list (zero allocation)
 */

// ─────────────────────────────────────────────
// Tracking context
// ─────────────────────────────────────────────

let _activeEffect: ReactiveEffect | null = null;
let _batchDepth = 0;
let _pendingHead: ReactiveEffect | null = null;
const _notifyBuf: ReactiveEffect[] = []; // reusable snapshot buffer

// ─────────────────────────────────────────────
// Link node — connects a Signal ↔ Effect
// ─────────────────────────────────────────────

interface Link {
  sig: Signal<any>;
  eff: ReactiveEffect;
  // Signal's subscriber list (doubly linked)
  prevSub: Link | null;
  nextSub: Link | null;
  // Effect's dependency list (doubly linked)
  prevDep: Link | null;
  nextDep: Link | null;
  // Epoch stamp for stale detection
  epoch: number;
}

// Link pool — avoid allocation in steady state
let _linkPool: Link | null = null;
let _linkPoolSize = 0;
const _LINK_POOL_MAX = 256;

function _allocLink(sig: Signal<any>, eff: ReactiveEffect, epoch: number): Link {
  if (_linkPool) {
    const link = _linkPool;
    _linkPool = link.nextDep; // reuse nextDep as pool chain
    _linkPoolSize--;
    link.sig = sig;
    link.eff = eff;
    link.prevSub = null;
    link.nextSub = null;
    link.prevDep = null;
    link.nextDep = null;
    link.epoch = epoch;
    return link;
  }
  return { sig, eff, prevSub: null, nextSub: null, prevDep: null, nextDep: null, epoch };
}

function _freeLink(link: Link): void {
  link.sig = null!;
  link.eff = null!;
  link.prevSub = null;
  link.nextSub = null;
  link.prevDep = null;
  if (_linkPoolSize < _LINK_POOL_MAX) {
    link.nextDep = _linkPool;
    _linkPool = link;
    _linkPoolSize++;
  } else {
    link.nextDep = null;
  }
}

// ─────────────────────────────────────────────
// Signal<T>
// ─────────────────────────────────────────────

export class Signal<T> {
  _value: T;
  _version = 0;
  _subsHead: Link | null = null;
  _subsTail: Link | null = null;
  private _equals: (a: T, b: T) => boolean;

  constructor(value: T, equals?: (a: T, b: T) => boolean) {
    this._value = value;
    this._equals = equals ?? Object.is;
  }

  get value(): T {
    if (_activeEffect) _track(this, _activeEffect);
    return this._value;
  }

  set value(next: T) {
    if (this._equals(this._value, next)) return;
    this._value = next;
    this._version++;
    _propagate(this);
  }

  update(fn: (prev: T) => T): void {
    this.value = fn(this._value);
  }

  peek(): T {
    return this._value;
  }

  get subscriberCount(): number {
    let n = 0;
    let link = this._subsHead;
    while (link) { n++; link = link.nextSub; }
    return n;
  }

  /** @internal */
  _removeSubscriber(effect: ReactiveEffect): void {
    // Walk subscriber list to find the link
    let link = this._subsHead;
    while (link) {
      if (link.eff === effect) {
        _unlinkSub(this, link);
        _freeLink(link);
        return;
      }
      link = link.nextSub;
    }
  }
}

// ── Tracking ──

function _track(sig: Signal<any>, eff: ReactiveEffect): void {
  // O(1) duplicate check: each effect stores a cursor that walks its dep list
  // sequentially. If deps are read in the same order (common case), cursor
  // always points to the right node — zero searching.
  const cursor = eff._trackCursor;
  if (cursor && cursor.sig === sig) {
    cursor.epoch = eff._epoch;
    eff._trackCursor = cursor.nextDep;
    return;
  }

  // Cursor miss — search remaining deps (rare: only when dep order changes)
  let link = cursor;
  while (link) {
    if (link.sig === sig) {
      link.epoch = eff._epoch;
      return;
    }
    link = link.nextDep;
  }

  // Genuinely new dep — allocate link
  const node = _allocLink(sig, eff, eff._epoch);

  // Append to effect's dep list
  if (eff._depsTail) {
    eff._depsTail.nextDep = node;
    node.prevDep = eff._depsTail;
  } else {
    eff._depsHead = node;
  }
  eff._depsTail = node;

  // Append to signal's subscriber list
  if (sig._subsTail) {
    sig._subsTail.nextSub = node;
    node.prevSub = sig._subsTail;
  } else {
    sig._subsHead = node;
  }
  sig._subsTail = node;
}

function _unlinkSub(sig: Signal<any>, link: Link): void {
  if (link.prevSub) link.prevSub.nextSub = link.nextSub;
  else sig._subsHead = link.nextSub;
  if (link.nextSub) link.nextSub.prevSub = link.prevSub;
  else sig._subsTail = link.prevSub;
}

function _unlinkDep(eff: ReactiveEffect, link: Link): void {
  if (link.prevDep) link.prevDep.nextDep = link.nextDep;
  else eff._depsHead = link.nextDep;
  if (link.nextDep) link.nextDep.prevDep = link.prevDep;
  else eff._depsTail = link.nextDep ? null : link.prevDep;
}

// ── Propagation ──

function _propagate(sig: Signal<any>): void {
  if (!sig._subsHead) return;

  if (_batchDepth > 0) {
    let link = sig._subsHead;
    while (link) {
      const eff = link.eff;
      if (!eff._queued) {
        eff._queued = true;
        eff._nextQueued = _pendingHead;
        _pendingHead = eff;
      }
      link = link.nextSub;
    }
    return;
  }

  // Single subscriber fast path (very common — no allocation)
  let link = sig._subsHead;
  if (link && !link.nextSub) {
    link.eff.run();
    return;
  }
  // Multiple subscribers — snapshot into reusable buffer
  let count = 0;
  while (link) {
    if (count >= _notifyBuf.length) _notifyBuf.push(link.eff);
    else _notifyBuf[count] = link.eff;
    count++;
    link = link.nextSub;
  }
  for (let i = 0; i < count; i++) _notifyBuf[i].run();
}

// ─────────────────────────────────────────────
// Computed<T> — lazy, version-based
// ─────────────────────────────────────────────

export class Computed<T> extends Signal<T> {
  private _fn: () => T;
  private _dirty = true;
  private _tracker: ReactiveEffect;

  constructor(fn: () => T, equals?: (a: T, b: T) => boolean) {
    super(undefined as T, equals);
    this._fn = fn;
    this._tracker = new ReactiveEffect(() => {});
    this._tracker._flags |= _FLAG_COMPUTED;
    this._tracker._ownerComputed = this;
  }

  override get value(): T {
    if (_activeEffect) _track(this, _activeEffect);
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
    _propagate(this);
  }

  private _recompute(): void {
    const prev = _activeEffect;
    _activeEffect = this._tracker;
    this._tracker._epoch++;
    this._tracker._trackCursor = this._tracker._depsHead;
    try {
      this._value = this._fn();
    } finally {
      _cleanStale(this._tracker);
      _activeEffect = prev;
    }
    this._dirty = false;
  }

  dispose(): void {
    this._tracker.dispose();
  }
}

// ─────────────────────────────────────────────
// ReactiveEffect
// ─────────────────────────────────────────────

const _FLAG_COMPUTED = 1;
const _FLAG_FIXED_DEPS = 4; // deps are fixed — skip re-tracking on run

export class ReactiveEffect {
  private _fn: () => void | (() => void);
  private _cleanupFn: (() => void) | null = null;
  private _active = true;
  private _running = false;
  _flags = 0;
  _ownerComputed: Computed<any> | null = null;

  // Dep tracking
  _depsHead: Link | null = null;
  _depsTail: Link | null = null;
  _trackCursor: Link | null = null; // sequential cursor for O(1) _track
  _epoch = 0;

  // Batch queue
  _queued = false;
  _nextQueued: ReactiveEffect | null = null;

  // Compat shim
  get dependencies(): { add: Function; clear: Function; size: number; [Symbol.iterator]: Function } {
    const self = this;
    return {
      get size() {
        let n = 0; let l = self._depsHead;
        while (l) { n++; l = l.nextDep; }
        return n;
      },
      add(sig: Signal<any>) { _track(sig, self); },
      clear() { _clearAllDeps(self); },
      *[Symbol.iterator]() {
        let l = self._depsHead;
        while (l) { yield l.sig; l = l.nextDep; }
      },
    };
  }

  constructor(fn: () => void | (() => void)) {
    this._fn = fn;
  }

  run(): void {
    if (!this._active || this._running) return;

    // Computed tracker → just mark dirty
    if ((this._flags & _FLAG_COMPUTED) && this._ownerComputed) {
      this._ownerComputed._markDirty();
      return;
    }

    // Fixed-deps fast path: skip all tracking machinery, just run
    if (this._flags & _FLAG_FIXED_DEPS) {
      this._running = true;
      if (this._cleanupFn) { this._cleanupFn(); this._cleanupFn = null; }
      const result = this._fn();
      if (typeof result === 'function') this._cleanupFn = result;
      this._running = false;
      return;
    }

    this._running = true;
    this.cleanup();

    const prev = _activeEffect;
    _activeEffect = this;
    this._epoch++;
    this._trackCursor = this._depsHead;

    try {
      const result = this._fn();
      if (typeof result === 'function') {
        this._cleanupFn = result;
      }
    } finally {
      _cleanStale(this);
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
    _clearAllDeps(this);
    this._queued = false;
  }
}

// Remove deps that weren't refreshed this epoch
function _cleanStale(eff: ReactiveEffect): void {
  let link = eff._depsHead;
  let prev: Link | null = null;
  const epoch = eff._epoch;
  while (link) {
    const next = link.nextDep;
    if (link.epoch !== epoch) {
      // Stale — unlink from signal and effect
      _unlinkSub(link.sig, link);
      // Unlink from effect's dep chain
      if (prev) prev.nextDep = next;
      else eff._depsHead = next;
      if (next) next.prevDep = prev;
      else eff._depsTail = prev;
      _freeLink(link);
    } else {
      prev = link;
    }
    link = next;
  }
}

function _clearAllDeps(eff: ReactiveEffect): void {
  let link = eff._depsHead;
  while (link) {
    const next = link.nextDep;
    _unlinkSub(link.sig, link);
    _freeLink(link);
    link = next;
  }
  eff._depsHead = null;
  eff._depsTail = null;
}

// ─────────────────────────────────────────────
// Public API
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
  try { return fn(); }
  finally { _activeEffect = prev; }
}

/**
 * @internal Fast untracked call — no try/finally (V8 can inline).
 */
export function _runUntracked<T>(fn: () => T): T {
  const prev = _activeEffect;
  _activeEffect = null;
  const result = fn();
  _activeEffect = prev;
  return result;
}

/**
 * @internal Create an effect with fixed deps — subscribes once, never re-tracks.
 * run() skips epoch/cursor/cleanStale — just calls fn directly.
 * Used by useEffect for maximum performance.
 */
export function _fixedEffect(
  deps: Signal<any>[],
  fn: () => void | (() => void),
): () => void {
  const eff = new ReactiveEffect(fn);

  // Subscribe to deps once via a normal tracked run
  const prev = _activeEffect;
  _activeEffect = eff;
  eff._epoch++;
  for (let i = 0; i < deps.length; i++) deps[i].value;
  _activeEffect = prev;

  // Lock deps — future run() calls skip tracking
  eff._flags |= _FLAG_FIXED_DEPS;

  // Run the callback for the first time (untracked — deps already set)
  const result = _runUntracked(fn);
  if (typeof result === 'function') (eff as any)._cleanupFn = result;

  return () => eff.dispose();
}


// ─────────────────────────────────────────────
// nextTick / watch
// ─────────────────────────────────────────────

let _tickPromise: Promise<void> | null = null;

export function nextTick(): Promise<void> {
  if (!_tickPromise) {
    _tickPromise = new Promise<void>(r => {
      queueMicrotask(() => { r(); _tickPromise = null; });
    });
  }
  return _tickPromise;
}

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

  let oldValues = getValues().slice();
  let initialized = false;
  let disposed = false;

  const dispose = effect(() => {
    const nv = getValues();
    if (!initialized) {
      initialized = true;
      if (options?.immediate) {
        callback(isMulti ? nv : nv[0], isMulti ? oldValues : oldValues[0]);
        if (options?.once) queueMicrotask(() => stop());
      }
      oldValues = nv.slice();
      return;
    }
    let changed = false;
    for (let i = 0; i < nv.length; i++) {
      if (!Object.is(nv[i], oldValues[i])) { changed = true; break; }
    }
    if (!changed) return;
    const pv = oldValues;
    oldValues = nv.slice();
    callback(isMulti ? nv : nv[0], isMulti ? pv : pv[0]);
    if (options?.once) queueMicrotask(() => stop());
  });

  function stop() { if (!disposed) { disposed = true; dispose(); } }
  return stop;
}
