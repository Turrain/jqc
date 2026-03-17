/**
 * JQC Hooks — React/Preact-style composable hooks for scopes.
 *
 * These work inside jqc.scope() factories or any function that
 * creates signals. No special rules — just functions that return
 * reactive state.
 *
 * ```ts
 * jqc.scope('app', ($el) => {
 *   const theme = useLocalStorage('theme', 'dark');
 *   const query = useDebounce(search, 300);
 *   const { width } = useWindowSize();
 *   const online = useOnline();
 *
 *   return { theme, query, width, online };
 * });
 * ```
 */

import { Signal, signal, computed, effect, untracked, _runUntracked, _fixedEffect } from './reactivity';

// ─────────────────────────────────────────────
// useEffect — React-style effect with dependency array
// ─────────────────────────────────────────────

/**
 * React-style effect with explicit dependency array.
 *
 * The callback only re-runs when a value in `deps` changes.
 * Reads inside the callback do NOT auto-track — only `deps` matter.
 * Return a cleanup function from the callback (runs before re-run and on dispose).
 *
 * ```ts
 * // Run when count changes (reads inside body are untracked)
 * useEffect(() => {
 *   console.log('count changed to', count.value);
 *   document.title = `Count: ${count.value} (other: ${other.value})`;
 *   // ^ other.value is read but does NOT trigger re-run
 * }, [count]);
 *
 * // Run once on mount (empty deps)
 * useEffect(() => {
 *   console.log('mounted');
 *   return () => console.log('destroyed');
 * }, []);
 *
 * // Run when any of multiple deps change
 * useEffect(() => {
 *   fetchData(page.value, search.value);
 * }, [page, search]);
 * ```
 */
/**
 * Fixed-dependency effect — subscribes to signals once, never re-tracks.
 * Faster than `effect()` because it skips tracking machinery on every run.
 *
 * ```ts
 * // 1.3x faster than effect() for same-dep updates
 * // 10x faster when callback reads signals it shouldn't react to
 * const stop = fixedEffect([count, page], () => {
 *   fetchData(count.value, page.value, search.value);
 *   //        ^^^^^^^^^^^  ^^^^^^^^^^  ^^^^^^^^^^^^
 *   //        triggers     triggers    read but ignored
 * });
 * ```
 */
export function fixedEffect(
  deps: Signal<any>[],
  callback: () => void | (() => void),
): () => void {
  return _fixedEffect(deps, callback);
}

/**
 * React-style effect with dependency array.
 * Uses fixedEffect internally when all deps are signals.
 *
 * ```ts
 * useEffect(() => { ... }, [count]);  // re-runs when count changes
 * useEffect(() => { ... }, []);       // run once
 * ```
 */
export function useEffect(
  callback: () => void | (() => void),
  deps: Array<Signal<any> | (() => any)>,
): () => void {
  if (deps.length === 0) {
    let cleanup: (() => void) | void;
    cleanup = callback();
    const dispose = () => { if (typeof cleanup === 'function') cleanup(); };
    const stop = effect(() => () => dispose());
    return () => { dispose(); stop(); };
  }

  // Fast path: all signals → fixedEffect
  if (deps.every(d => d instanceof Signal)) {
    return _fixedEffect(deps as Signal<any>[], callback);
  }

  // Getter deps need re-evaluation each run
  let cleanupFn: (() => void) | void;
  const n = deps.length;

  const dispose = effect(() => {
    for (let i = 0; i < n; i++) {
      const d = deps[i];
      if (d instanceof Signal) d.value;
      else (d as () => any)();
    }
    if (cleanupFn) (cleanupFn as () => void)();
    cleanupFn = _runUntracked(callback);
  });

  return () => {
    if (cleanupFn) (cleanupFn as () => void)();
    dispose();
  };
}

// ─────────────────────────────────────────────
// useLocalStorage — persist signal to localStorage
// ─────────────────────────────────────────────

/**
 * Signal backed by localStorage. Reads on init, writes on change.
 *
 * ```ts
 * const theme = useLocalStorage('theme', 'light');
 * theme.value = 'dark'; // saved to localStorage
 * ```
 */
export function useLocalStorage<T>(key: string, initial: T): Signal<T> {
  let value = initial;
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) value = JSON.parse(stored);
  } catch { /* use initial */ }

  const s = signal(value);

  effect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(s.value));
    } catch { /* ignore quota errors */ }
  });

  return s;
}

// ─────────────────────────────────────────────
// useDebounce — debounced reactive value
// ─────────────────────────────────────────────

/**
 * Returns a signal that updates `ms` after the source stops changing.
 *
 * ```ts
 * const search = signal('');
 * const debouncedSearch = useDebounce(search, 300);
 * // debouncedSearch.value updates 300ms after last search change
 * ```
 */
export function useDebounce<T>(source: Signal<T>, ms: number): Signal<T> {
  const debounced = signal(source.peek());
  let timer: ReturnType<typeof setTimeout>;

  effect(() => {
    const val = source.value;
    clearTimeout(timer);
    timer = setTimeout(() => { debounced.value = val; }, ms);
    return () => clearTimeout(timer);
  });

  return debounced;
}

// ─────────────────────────────────────────────
// useThrottle — throttled reactive value
// ─────────────────────────────────────────────

/**
 * Returns a signal that updates at most once per `ms`.
 */
export function useThrottle<T>(source: Signal<T>, ms: number): Signal<T> {
  const throttled = signal(source.peek());
  let lastRun = 0;
  let timer: ReturnType<typeof setTimeout>;

  effect(() => {
    const val = source.value;
    const now = Date.now();
    const remaining = ms - (now - lastRun);

    clearTimeout(timer);
    if (remaining <= 0) {
      lastRun = now;
      throttled.value = val;
    } else {
      timer = setTimeout(() => {
        lastRun = Date.now();
        throttled.value = source.peek();
      }, remaining);
    }
    return () => clearTimeout(timer);
  });

  return throttled;
}

// ─────────────────────────────────────────────
// useReducer — Redux-style state management
// ─────────────────────────────────────────────

/**
 * Signal managed by a reducer function.
 *
 * ```ts
 * const [state, dispatch] = useReducer((state, action) => {
 *   switch (action.type) {
 *     case 'increment': return { count: state.count + 1 };
 *     case 'decrement': return { count: state.count - 1 };
 *     default: return state;
 *   }
 * }, { count: 0 });
 *
 * dispatch({ type: 'increment' });
 * ```
 */
export function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initial: S,
): [Signal<S>, (action: A) => void] {
  const state = signal(initial);
  const dispatch = (action: A) => {
    state.value = reducer(state.peek(), action);
  };
  return [state, dispatch];
}

// ─────────────────────────────────────────────
// useMediaQuery — reactive CSS media query
// ─────────────────────────────────────────────

/**
 * Signal that tracks a CSS media query.
 *
 * ```ts
 * const isMobile = useMediaQuery('(max-width: 768px)');
 * const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
 * ```
 */
export function useMediaQuery(query: string): Signal<boolean> {
  const mql = window.matchMedia(query);
  const matches = signal(mql.matches);

  const handler = (e: MediaQueryListEvent) => { matches.value = e.matches; };
  mql.addEventListener('change', handler);

  // Return cleanup via effect
  effect(() => {
    return () => mql.removeEventListener('change', handler);
  });

  return matches;
}

// ─────────────────────────────────────────────
// useWindowSize — reactive window dimensions
// ─────────────────────────────────────────────

/**
 * ```ts
 * const { width, height } = useWindowSize();
 * ```
 */
export function useWindowSize(): { width: Signal<number>; height: Signal<number> } {
  const width = signal(window.innerWidth);
  const height = signal(window.innerHeight);

  const handler = () => {
    width.value = window.innerWidth;
    height.value = window.innerHeight;
  };

  window.addEventListener('resize', handler, { passive: true });
  effect(() => () => window.removeEventListener('resize', handler));

  return { width, height };
}

// ─────────────────────────────────────────────
// useOnline — reactive online/offline status
// ─────────────────────────────────────────────

/**
 * ```ts
 * const online = useOnline();
 * // online.value === true/false
 * ```
 */
export function useOnline(): Signal<boolean> {
  const online = signal(navigator.onLine);

  const onOnline = () => { online.value = true; };
  const onOffline = () => { online.value = false; };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  effect(() => () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  });

  return online;
}

// ─────────────────────────────────────────────
// useInterval — reactive interval
// ─────────────────────────────────────────────

/**
 * Runs a callback every `ms`. Returns signal with tick count.
 * Cleanup is automatic.
 *
 * ```ts
 * const ticks = useInterval(() => console.log('tick'), 1000);
 * ```
 */
export function useInterval(callback: () => void, ms: number): Signal<number> {
  const ticks = signal(0);
  const id = setInterval(() => {
    callback();
    ticks.update(n => n + 1);
  }, ms);

  effect(() => () => clearInterval(id));

  return ticks;
}

// ─────────────────────────────────────────────
// useTimeout — one-shot delayed action
// ─────────────────────────────────────────────

/**
 * ```ts
 * const { ready, reset } = useTimeout(3000);
 * // ready.value becomes true after 3 seconds
 * ```
 */
export function useTimeout(ms: number): { ready: Signal<boolean>; reset: () => void } {
  const ready = signal(false);
  let timer: ReturnType<typeof setTimeout>;

  function start() {
    clearTimeout(timer);
    ready.value = false;
    timer = setTimeout(() => { ready.value = true; }, ms);
  }

  start();
  effect(() => () => clearTimeout(timer));

  return { ready, reset: start };
}

// ─────────────────────────────────────────────
// useClickOutside — detect clicks outside element
// ─────────────────────────────────────────────

/**
 * ```ts
 * useClickOutside($dropdown, () => { open.value = false; });
 * ```
 */
export function useClickOutside($el: JQuery, callback: () => void): () => void {
  const handler = (e: Event) => {
    if (!$el[0]?.contains(e.target as Node)) callback();
  };

  document.addEventListener('mousedown', handler, true);
  const dispose = () => document.removeEventListener('mousedown', handler, true);
  effect(() => () => dispose());

  return dispose;
}

// ─────────────────────────────────────────────
// useHover — reactive hover state
// ─────────────────────────────────────────────

/**
 * ```ts
 * const hovered = useHover($el);
 * ```
 */
export function useHover($el: JQuery): Signal<boolean> {
  const hovered = signal(false);
  $el.on('mouseenter.jqc-hover', () => { hovered.value = true; });
  $el.on('mouseleave.jqc-hover', () => { hovered.value = false; });
  effect(() => () => $el.off('.jqc-hover'));
  return hovered;
}

// ─────────────────────────────────────────────
// useFocus — reactive focus state
// ─────────────────────────────────────────────

/**
 * ```ts
 * const focused = useFocus($input);
 * ```
 */
export function useFocus($el: JQuery): Signal<boolean> {
  const focused = signal(false);
  $el.on('focus.jqc-focus', () => { focused.value = true; });
  $el.on('blur.jqc-focus', () => { focused.value = false; });
  effect(() => () => $el.off('.jqc-focus'));
  return focused;
}

// ─────────────────────────────────────────────
// useToggle — boolean toggle
// ─────────────────────────────────────────────

/**
 * ```ts
 * const [dark, toggleDark] = useToggle(false);
 * toggleDark(); // dark.value = true
 * ```
 */
export function useToggle(initial = false): [Signal<boolean>, () => void] {
  const s = signal(initial);
  return [s, () => { s.value = !s.peek(); }];
}

// ─────────────────────────────────────────────
// usePrevious — track previous value
// ─────────────────────────────────────────────

/**
 * ```ts
 * const prev = usePrevious(count);
 * // prev.value is the value of count before the last change
 * ```
 */
export function usePrevious<T>(source: Signal<T>): Signal<T | undefined> {
  const prev = signal<T | undefined>(undefined);
  let current = source.peek();

  effect(() => {
    const next = source.value;
    if (next !== current) {
      prev.value = current;
      current = next;
    }
  });

  return prev;
}

// ─────────────────────────────────────────────
// useCounter — numeric counter with helpers
// ─────────────────────────────────────────────

/**
 * ```ts
 * const { count, inc, dec, reset, set } = useCounter(0);
 * ```
 */
export function useCounter(initial = 0) {
  const count = signal(initial);
  return {
    count,
    inc: (by = 1) => count.update(n => n + by),
    dec: (by = 1) => count.update(n => n - by),
    reset: () => { count.value = initial; },
    set: (n: number) => { count.value = n; },
  };
}
