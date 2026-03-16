/**
 * JQC Async — Solid.js-inspired async data primitives.
 *
 * resource() wraps an async fetcher with reactive loading/error/data signals.
 * Integrates with the signal system: reading resource.data inside an effect
 * auto-subscribes. Source signals trigger automatic refetch.
 *
 * ```ts
 * const userId = signal(1);
 * const user = resource(userId, (id) => fetch(`/api/users/${id}`).then(r => r.json()));
 *
 * effect(() => {
 *   if (user.loading.value) { showSpinner(); return; }
 *   if (user.error.value) { showError(user.error.value); return; }
 *   render(user.data.value);
 * });
 * ```
 */

import { Signal, signal, effect } from './reactivity';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type ResourceState = 'idle' | 'loading' | 'ready' | 'error';

export interface Resource<T> {
  /** The fetched data (undefined while loading or on error) */
  readonly data: Signal<T | undefined>;
  /** True while the fetcher is in-flight */
  readonly loading: Signal<boolean>;
  /** The error if the fetcher rejected, null otherwise */
  readonly error: Signal<Error | null>;
  /** Current state: 'idle' | 'loading' | 'ready' | 'error' */
  readonly state: Signal<ResourceState>;
  /** Re-trigger the fetcher */
  refetch(): void;
  /** Manually overwrite the cached data without refetching */
  mutate(value: T): void;
}

// ─────────────────────────────────────────────
// resource()
// ─────────────────────────────────────────────

/**
 * Create a reactive async data resource.
 *
 * **Without source** — fetches once on creation:
 * ```ts
 * const users = resource(() => fetch('/api/users').then(r => r.json()));
 * ```
 *
 * **With source** — refetches when the source signal changes:
 * ```ts
 * const userId = signal(1);
 * const user = resource(userId, (id) => fetch(`/api/users/${id}`).then(r => r.json()));
 * ```
 */
export function resource<T>(fetcher: () => Promise<T>): Resource<T>;
export function resource<T, S>(
  source: Signal<S> | (() => S),
  fetcher: (sourceValue: S) => Promise<T>,
): Resource<T>;
export function resource<T, S>(
  sourceOrFetcher: Signal<S> | (() => S) | (() => Promise<T>),
  maybeFetcher?: (sourceValue: S) => Promise<T>,
): Resource<T> {
  const hasSource = maybeFetcher !== undefined;
  const source = hasSource ? (sourceOrFetcher as Signal<S> | (() => S)) : null;
  const fetcher = hasSource
    ? maybeFetcher!
    : (sourceOrFetcher as unknown as () => Promise<T>);

  const data = signal<T | undefined>(undefined);
  const loading = signal(false);
  const error = signal<Error | null>(null);
  const state = signal<ResourceState>('idle');

  let version = 0; // Prevents stale responses from overwriting newer ones
  const _refetchTrigger = signal(0);

  function doFetch(sourceValue?: S): void {
    const currentVersion = ++version;
    loading.value = true;
    error.value = null;
    state.value = 'loading';

    const promise = hasSource
      ? (fetcher as (s: S) => Promise<T>)(sourceValue as S)
      : (fetcher as unknown as () => Promise<T>)();

    promise.then(
      (result) => {
        if (currentVersion !== version) return; // stale
        data.value = result;
        loading.value = false;
        state.value = 'ready';
      },
      (err) => {
        if (currentVersion !== version) return; // stale
        error.value = err instanceof Error ? err : new Error(String(err));
        loading.value = false;
        state.value = 'error';
      },
    );
  }

  // Set up the reactive effect
  if (hasSource) {
    effect(() => {
      const _trigger = _refetchTrigger.value; // track refetch trigger
      const sourceValue = source instanceof Signal ? source.value : (source as () => S)();
      doFetch(sourceValue);
    });
  } else {
    // No source — fetch once, and on refetch trigger
    effect(() => {
      const _trigger = _refetchTrigger.value;
      doFetch();
    });
  }

  return {
    data,
    loading,
    error,
    state,
    refetch() {
      _refetchTrigger.update(n => n + 1);
    },
    mutate(value: T) {
      data.value = value;
      state.value = 'ready';
      error.value = null;
      loading.value = false;
    },
  };
}
