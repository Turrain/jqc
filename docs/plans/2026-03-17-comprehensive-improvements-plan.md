# JQC Comprehensive Improvements — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Close all feature gaps between JQC and Alpine.js/Solid.js/Vue 3/Svelte 5 — adding expression evaluation, advanced reactivity (watch/nextTick/resource), 8 new directives, component authoring power (composables/props/typed events/async), enhanced registry, and server hydration.

**Architecture:** The expression evaluation engine in directives.ts is the foundation — it unlocks data-if, data-for, and all expression-aware directives. Reactivity primitives (watch/nextTick/resource) go in reactivity.ts and a new async.ts. New directives extend the existing processor map. Component features (ctx.use, props, typed events) extend ComponentContext in core.ts. Registry/hydration are new files.

**Tech Stack:** TypeScript, jQuery (peer dep), no build step required, no test framework currently (tests are manual via examples.ts).

**Design doc:** `docs/plans/2026-03-17-comprehensive-improvements-design.md`

---

## Phase 1 — Foundation

### Task 1: Expression Evaluation Engine

**Files:**
- Modify: `directives.ts` (lines 87-101, 132-251, 338-384)

**Step 1: Add expression cache and evaluator**

Add after the existing `resolveMethod` function (after line 126):

```ts
// ─────────────────────────────────────────────
// Expression evaluation (Alpine.js-style)
// ─────────────────────────────────────────────

const _exprCache = new Map<string, Function>();
const _identifierRe = /^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/;

/**
 * Evaluate a JavaScript expression against a reactive scope.
 * Fast-paths plain identifiers (backward compatible).
 * Full expressions use new Function() with a scope proxy.
 */
function evaluate(scope: Scope, expr: string, proxy?: any): any {
  // Fast path: plain identifier like "count" or "user.name"
  if (_identifierRe.test(expr)) {
    return resolve(scope, expr);
  }

  // Compile and cache the expression
  let fn = _exprCache.get(expr);
  if (!fn) {
    try {
      fn = new Function('$scope', `with($scope){return(${expr})}`);
    } catch (e) {
      console.warn(`[JQC] Invalid expression: "${expr}"`, e);
      return undefined;
    }
    _exprCache.set(expr, fn);
  }

  return fn(proxy ?? createScopeProxy(scope));
}

/**
 * Evaluate an expression as a statement (for event handlers).
 * Allows assignments like "count = count + 1".
 */
function evaluateStatement(scope: Scope, expr: string, proxy?: any, event?: JQuery.Event, el?: HTMLElement): void {
  const key = `__stmt__${expr}`;
  let fn = _exprCache.get(key);
  if (!fn) {
    try {
      fn = new Function('$scope', '$event', '$el', `with($scope){${expr}}`);
    } catch (e) {
      console.warn(`[JQC] Invalid statement: "${expr}"`, e);
      return;
    }
    _exprCache.set(key, fn);
  }
  fn(proxy ?? createScopeProxy(scope), event, el);
}
```

**Step 2: Add scope proxy**

Add after the evaluator code:

```ts
/**
 * Create a Proxy that auto-unwraps Signal/Computed on read and auto-wraps on write.
 * This lets expressions like "count > 0" work without .value.
 */
function createScopeProxy(scope: Scope, extras?: Record<string, any>): any {
  return new Proxy(scope, {
    get(target, prop: string) {
      // Symbol or internal — pass through
      if (typeof prop === 'symbol') return (target as any)[prop];
      // Magic properties
      if (extras && prop in extras) return extras[prop];
      const val = target[prop];
      if (val instanceof Signal || val instanceof Computed) return val.value;
      return val;
    },
    set(target, prop: string, value) {
      const existing = target[prop];
      if (existing instanceof Signal && !(existing instanceof Computed)) {
        existing.value = value;
        return true;
      }
      target[prop] = value;
      return true;
    },
    has(target, prop) {
      // Required for `with()` statement to work — tells JS the prop exists in scope
      if (extras && prop in extras) return true;
      return prop in target;
    },
  });
}
```

**Step 3: Update all directive processors to use evaluate()**

Replace each directive processor's `resolve(scope, expression)` calls with `evaluate(scope, expression, proxy)`. The `on` handler uses `evaluateStatement()` as a fallback when the expression isn't a method name.

Replace the existing `directives` object (lines 132-251) with:

```ts
const directives: Record<string, DirectiveProcessor> = {
  text($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.text(evaluate(scope, expression, proxy) ?? ''); }),
    );
  },

  html($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.html(evaluate(scope, expression, proxy) ?? ''); }),
    );
  },

  show($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.toggle(!!evaluate(scope, expression, proxy)); }),
    );
  },

  hide($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.toggle(!evaluate(scope, expression, proxy)); }),
    );
  },

  class($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.toggleClass(arg, !!evaluate(scope, expression, proxy)); }),
    );
  },

  attr($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => {
        const val = evaluate(scope, expression, proxy);
        if (val == null || val === false) {
          $el.removeAttr(arg);
        } else {
          $el.attr(arg, val === true ? '' : String(val));
        }
      }),
    );
  },

  prop($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.prop(arg, evaluate(scope, expression, proxy)); }),
    );
  },

  css($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const prop = arg.replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.css(prop, evaluate(scope, expression, proxy)); }),
    );
  },

  val($el, { expression, arg }, scope, disposeList) {
    // Parse modifiers from arg: val.lazy, val.debounce.300, val.number, val.trim
    const modifiers = arg ? arg.split('.') : [];
    const isLazy = modifiers.includes('lazy');
    const isTrim = modifiers.includes('trim');
    const isNumber = modifiers.includes('number');
    const debounceIdx = modifiers.indexOf('debounce');
    const debounceMs = debounceIdx >= 0 ? parseInt(modifiers[debounceIdx + 1] || '250', 10) : 0;

    const target = scope[expression];
    const proxy = createScopeProxy(scope);

    // Signal → DOM
    disposeList.push(
      effect(() => {
        const val = evaluate(scope, expression, proxy);
        if ($el.val() !== String(val)) {
          $el.val(val ?? '');
        }
      }),
    );

    // DOM → Signal (if writable signal)
    if (target instanceof Signal && !(target instanceof Computed)) {
      const events = isLazy ? 'change' : 'input change';
      let debounceTimer: ReturnType<typeof setTimeout> | undefined;

      const handler = function (this: HTMLElement) {
        const doUpdate = () => {
          let val: any = $(this).val();
          const inputType = $(this).attr('type');
          if (inputType === 'number' || inputType === 'range' || isNumber) {
            val = Number(val);
          } else if ($(this).is('[type="checkbox"]')) {
            val = (this as HTMLInputElement).checked;
          } else if (typeof val === 'string' && isTrim) {
            val = val.trim();
          }
          target.value = val;
        };

        if (debounceMs > 0) {
          clearTimeout(debounceTimer);
          debounceTimer = setTimeout(doUpdate, debounceMs);
        } else {
          doUpdate();
        }
      };

      $el.on(events, handler);
      disposeList.push(() => {
        $el.off(events, handler);
        if (debounceTimer) clearTimeout(debounceTimer);
      });
    }
  },

  on($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;

    // Parse modifiers: data-on:click.prevent.debounce.300="handler"
    const parts = arg.split('.');
    const eventName = parts[0];
    const modifiers = parts.slice(1);

    // Key modifier map
    const keyMap: Record<string, string> = {
      enter: 'Enter', escape: 'Escape', space: ' ', tab: 'Tab',
      'arrow-up': 'ArrowUp', 'arrow-down': 'ArrowDown',
      'arrow-left': 'ArrowLeft', 'arrow-right': 'ArrowRight',
      backspace: 'Backspace', delete: 'Delete',
    };

    // Check for debounce/throttle with ms value
    let debounceMs = 0;
    let throttleMs = 0;
    for (let i = 0; i < modifiers.length; i++) {
      if (modifiers[i] === 'debounce') {
        debounceMs = parseInt(modifiers[i + 1] || '250', 10);
        if (!isNaN(debounceMs)) modifiers.splice(i + 1, 1); // remove the ms value
      }
      if (modifiers[i] === 'throttle') {
        throttleMs = parseInt(modifiers[i + 1] || '250', 10);
        if (!isNaN(throttleMs)) modifiers.splice(i + 1, 1);
      }
    }

    const proxy = createScopeProxy(scope);

    // Try to resolve as method first, fallback to statement evaluation
    const method = resolveMethod(scope, expression);

    let coreHandler = function (this: HTMLElement, e: JQuery.Event) {
      // Key modifiers
      for (const mod of modifiers) {
        if (mod in keyMap) {
          if ((e.originalEvent as KeyboardEvent)?.key !== keyMap[mod]) return;
        }
      }
      // Modifier key checks
      if (modifiers.includes('shift') && !e.shiftKey) return;
      if (modifiers.includes('ctrl') && !e.ctrlKey) return;
      if (modifiers.includes('alt') && !e.altKey) return;
      if (modifiers.includes('meta') && !e.metaKey) return;

      if (modifiers.includes('prevent')) e.preventDefault();
      if (modifiers.includes('stop')) e.stopPropagation();
      if (modifiers.includes('self') && e.target !== this) return;

      if (method) {
        method.call(scope, e, this);
      } else {
        evaluateStatement(scope, expression, proxy, e, this);
      }
    };

    // Wrap with debounce
    if (debounceMs > 0) {
      let timer: ReturnType<typeof setTimeout>;
      const original = coreHandler;
      coreHandler = function (this: HTMLElement, e: JQuery.Event) {
        clearTimeout(timer);
        const el = this;
        const evt = e;
        timer = setTimeout(() => original.call(el, evt), debounceMs);
      };
    }

    // Wrap with throttle
    if (throttleMs > 0) {
      let lastRun = 0;
      const original = coreHandler;
      coreHandler = function (this: HTMLElement, e: JQuery.Event) {
        const now = Date.now();
        if (now - lastRun >= throttleMs) {
          lastRun = now;
          original.call(this, e);
        }
      };
    }

    // Determine event target
    let $target: JQuery = $el;
    if (modifiers.includes('window')) $target = $(window as any);
    else if (modifiers.includes('document')) $target = $(document as any);

    // Outside modifier
    if (modifiers.includes('outside')) {
      const outsideHandler = (e: JQuery.Event) => {
        if (!$el[0]?.contains(e.target as Node)) {
          coreHandler.call($el[0]!, e);
        }
      };
      $(document).on(eventName, outsideHandler);
      disposeList.push(() => $(document).off(eventName, outsideHandler));
      return;
    }

    $target.on(eventName, coreHandler);
    disposeList.push(() => $target.off(eventName, coreHandler));

    // Once modifier: auto-remove after first trigger
    if (modifiers.includes('once')) {
      const origHandler = coreHandler;
      const onceWrapper = function (this: HTMLElement, e: JQuery.Event) {
        origHandler.call(this, e);
        $target.off(eventName, onceWrapper);
      };
      $target.off(eventName, coreHandler);
      $target.on(eventName, onceWrapper);
      disposeList.push(() => $target.off(eventName, onceWrapper));
    }
  },

  ref() {
    // refs are collected separately
  },

  ignore() {
    // handled in the scanner, not as a reactive binding
  },

  cloak() {
    // removed after initialization in attach()/boot()
  },
};
```

**Step 4: Update the `attach()` function to use scope proxy and data-cloak**

In the `attach()` function body, add data-cloak removal after initialization. Update directive processing to pass the proxy. Also add `data-ignore` skip logic.

Replace the `processEl` / `$root.find('*').each` block (around lines 358-371):

```ts
  const proxy = createScopeProxy(scope, { $refs, $el: $root, $emit: (...args: any[]) => {} });

  // Process directives on root and all descendants
  const processEl = ($el: JQuery) => {
    const bindings = parseDirectives($el);
    for (const binding of bindings) {
      const processor = directives[binding.name];
      if (processor) {
        processor($el, binding, scope, disposeList);
      }
    }
  };

  processEl($root);
  $root.find('*').each(function () {
    // Skip data-ignore subtrees
    if ($(this).is('[data-ignore]') || $(this).parents('[data-ignore]').length > 0) return;
    processEl($(this));
  });

  $root.removeAttr('data-cloak');
  $root.attr('data-jqc-attached', 'true');
```

**Step 5: Update `boot()` to remove data-cloak**

After the `attach()` call inside boot, no additional change is needed — attach already handles cloak.

**Step 6: Commit**

```bash
git add directives.ts
git commit -m "feat: expression evaluation engine, scope proxy, enhanced event/val modifiers, data-ignore, data-cloak"
```

---

### Task 2: watch() and nextTick()

**Files:**
- Modify: `reactivity.ts` (append after line 273)

**Step 1: Add nextTick()**

Append to reactivity.ts:

```ts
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
```

**Step 2: Add watch()**

Append to reactivity.ts:

```ts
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
```

**Step 3: Commit**

```bash
git add reactivity.ts
git commit -m "feat: add watch() and nextTick() reactive primitives"
```

---

### Task 3: resource() — Async Data Primitive

**Files:**
- Create: `async.ts`

**Step 1: Create async.ts**

```ts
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
```

**Step 2: Commit**

```bash
git add async.ts
git commit -m "feat: add resource() async data primitive"
```

---

### Task 4: Fix derived store subscribe() + better produce()

**Files:**
- Modify: `stores.ts` (lines 167-216)

**Step 1: Fix derived subscribe**

Replace the `derived` function's `subscribe` method (around line 184-192):

```ts
    subscribe(fn: Subscriber<T>): Unsubscribe {
      fn(_computed.peek()); // immediate call with current value
      const dispose = effect(() => {
        const val = _computed.value;
        fn(val);
      });
      return () => dispose();
    },
```

**Step 2: Improve produce() with deep clone**

Replace the entire `produce` function and add `deepClone` (lines 208-216):

```ts
/**
 * Deep clone helper for immutable state updates.
 * Handles plain objects, arrays, Date, RegExp, Map, Set.
 */
function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return new Date(obj.getTime()) as T;
  if (obj instanceof RegExp) return new RegExp(obj.source, obj.flags) as T;
  if (obj instanceof Map) return new Map(Array.from(obj.entries()).map(([k, v]) => [deepClone(k), deepClone(v)])) as T;
  if (obj instanceof Set) return new Set(Array.from(obj).map(deepClone)) as T;
  if (Array.isArray(obj)) return obj.map(deepClone) as T;
  const clone = Object.create(Object.getPrototypeOf(obj));
  for (const key of Object.keys(obj)) {
    clone[key] = deepClone((obj as any)[key]);
  }
  return clone;
}

/**
 * Deep-clone-and-mutate helper for immutable updates on stores.
 * Unlike the previous shallow version, this handles nested objects correctly.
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
    const draft = deepClone(value);
    recipe(draft);
    return draft;
  };
}
```

**Step 3: Commit**

```bash
git add stores.ts
git commit -m "fix: derived store subscribe() now reactive, produce() now deep-clones"
```

---

## Phase 2 — Directives

### Task 5: data-if and data-for directives

**Files:**
- Modify: `directives.ts`

**Step 1: Add data-if directive processor**

Add to the `directives` object:

```ts
  if($el, { expression }, scope, disposeList) {
    // data-if must be on a <template> element
    const el = $el[0];
    if (!el || !(el instanceof HTMLTemplateElement)) {
      console.warn(`[JQC] data-if must be on a <template> element`);
      return;
    }

    const template = el;
    let $rendered: JQuery | null = null;
    let childDisposers: Array<() => void> = [];
    const proxy = createScopeProxy(scope);
    const $placeholder = $(document.createComment(`jqc-if: ${expression}`));
    $el.before($placeholder);
    $el.remove(); // remove the <template> from DOM

    disposeList.push(
      effect(() => {
        const value = evaluate(scope, expression, proxy);
        if (value) {
          if (!$rendered) {
            // Clone template content and insert
            const fragment = template.content.cloneNode(true) as DocumentFragment;
            $rendered = $(fragment.children as unknown as HTMLElement[]);
            $placeholder.after($rendered);
            // Process directives on the newly inserted elements
            $rendered.each(function () {
              processElRecursive($(this), scope, childDisposers);
            });
          }
        } else {
          if ($rendered) {
            // Dispose child directives and remove from DOM
            for (const d of childDisposers) d();
            childDisposers = [];
            $rendered.remove();
            $rendered = null;
          }
        }
      }),
    );

    disposeList.push(() => {
      for (const d of childDisposers) d();
      $rendered?.remove();
      $placeholder.remove();
    });
  },
```

**Step 2: Add data-for directive processor**

```ts
  for($el, { expression, arg }, scope, disposeList) {
    const el = $el[0];
    if (!el || !(el instanceof HTMLTemplateElement)) {
      console.warn(`[JQC] data-for must be on a <template> element`);
      return;
    }

    // Parse "item in items" or "(item, index) in items"
    const forMatch = expression.match(/^\(?(\w+)(?:\s*,\s*(\w+))?\)?\s+in\s+(.+)$/);
    if (!forMatch) {
      console.warn(`[JQC] Invalid data-for expression: "${expression}"`);
      return;
    }

    const [, itemVar, indexVar, iterableExpr] = forMatch;
    const keyExpr = $el.attr('data-key') || null;

    const template = el;
    const $placeholder = $(document.createComment(`jqc-for: ${expression}`));
    $el.before($placeholder);
    $el.remove();

    interface ForItem { key: any; $el: JQuery; disposers: Array<() => void> }
    let tracked: ForItem[] = [];
    const proxy = createScopeProxy(scope);

    disposeList.push(
      effect(() => {
        const items: any[] = evaluate(scope, iterableExpr, proxy) ?? [];
        const newTracked: ForItem[] = [];
        const oldKeyMap = new Map(tracked.map((t, i) => [t.key, i]));
        const newKeys = items.map((item, i) => keyExpr ? evaluate({ ...scope, [itemVar]: item, ...(indexVar ? { [indexVar]: i } : {}) }, keyExpr) : i);
        const newKeySet = new Set(newKeys);

        // Remove old items not in new list
        for (const old of tracked) {
          if (!newKeySet.has(old.key)) {
            for (const d of old.disposers) d();
            old.$el.remove();
          }
        }

        // Build new tracked list
        for (let i = 0; i < items.length; i++) {
          const k = newKeys[i];
          const existingIdx = oldKeyMap.get(k);

          if (existingIdx !== undefined && newKeySet.has(k)) {
            // Reuse and re-process
            const existing = tracked[existingIdx];
            for (const d of existing.disposers) d();
            existing.disposers = [];

            // Create child scope with loop variables
            const childScope: Scope = { ...scope, [itemVar]: items[i] };
            if (indexVar) childScope[indexVar] = i;
            existing.$el.each(function () {
              processElRecursive($(this), childScope, existing.disposers);
            });
            newTracked.push({ key: k, $el: existing.$el, disposers: existing.disposers });
          } else {
            // Create new item
            const fragment = template.content.cloneNode(true) as DocumentFragment;
            const $item = $(fragment.children as unknown as HTMLElement[]);
            const childScope: Scope = { ...scope, [itemVar]: items[i] };
            if (indexVar) childScope[indexVar] = i;
            const disposers: Array<() => void> = [];
            $item.each(function () {
              processElRecursive($(this), childScope, disposers);
            });
            newTracked.push({ key: k, $el: $item, disposers });
          }
        }

        // Reorder DOM
        let $lastEl = $placeholder;
        for (const t of newTracked) {
          $lastEl.after(t.$el);
          $lastEl = t.$el.last();
        }

        tracked = newTracked;
      }),
    );

    disposeList.push(() => {
      for (const t of tracked) {
        for (const d of t.disposers) d();
        t.$el.remove();
      }
      $placeholder.remove();
    });
  },
```

**Step 3: Add processElRecursive helper**

Add a helper function that the `if` and `for` directives use to recursively process child elements:

```ts
function processElRecursive($el: JQuery, scope: Scope, disposeList: Array<() => void>): void {
  const bindings = parseDirectives($el);
  for (const binding of bindings) {
    const processor = directives[binding.name];
    if (processor) {
      processor($el, binding, scope, disposeList);
    }
  }
  $el.find('*').each(function () {
    if ($(this).is('[data-ignore]') || $(this).parents('[data-ignore]').length > 0) return;
    const childBindings = parseDirectives($(this));
    for (const binding of childBindings) {
      const processor = directives[binding.name];
      if (processor) {
        processor($(this), binding, scope, disposeList);
      }
    }
  });
}
```

**Step 4: Add 'if', 'for', 'ignore', 'cloak' to DIRECTIVE_NAMES**

Ensure the directive names set includes the new ones. They are already added when we put them in the `directives` object, but we should also update the parseDirectives to handle `data-if`, `data-for` on `<template>` elements.

**Step 5: Commit**

```bash
git add directives.ts
git commit -m "feat: add data-if and data-for directives with expression support"
```

---

### Task 6: data-transition directive

**Files:**
- Modify: `directives.ts`

**Step 1: Add transition-aware show directive**

Replace the `show` directive processor to check for `data-transition*` attributes:

```ts
  show($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    const hasTransition = $el[0]?.hasAttribute('data-transition') ||
      Array.from($el[0]?.attributes ?? []).some(a => a.name.startsWith('data-transition:'));

    if (!hasTransition) {
      // Simple toggle (existing behavior)
      disposeList.push(
        effect(() => { $el.toggle(!!evaluate(scope, expression, proxy)); }),
      );
      return;
    }

    // Transition-aware show/hide
    const getTransitionClasses = (phase: 'enter' | 'leave') => {
      const base = $el.attr(`data-transition:${phase}`) || '';
      const start = $el.attr(`data-transition:${phase}-start`) || '';
      const end = $el.attr(`data-transition:${phase}-end`) || '';

      // Default transition if bare data-transition with no custom classes
      if (!base && !start && !end && $el[0]?.hasAttribute('data-transition')) {
        return phase === 'enter'
          ? { base: 'transition ease-out duration-150', start: 'opacity-0 scale-95', end: 'opacity-100 scale-100' }
          : { base: 'transition ease-in duration-100', start: 'opacity-100 scale-100', end: 'opacity-0 scale-95' };
      }
      return { base, start, end };
    };

    let isShown = false;
    let transitioning = false;

    disposeList.push(
      effect(() => {
        const shouldShow = !!evaluate(scope, expression, proxy);
        if (shouldShow === isShown) return;
        isShown = shouldShow;

        if (transitioning) {
          // Cancel in-progress transition
          $el.removeClass($el.attr('class')?.split(' ').filter(c => c.startsWith('transition') || c.startsWith('opacity') || c.startsWith('scale')).join(' ') || '');
        }

        if (shouldShow) {
          const { base, start, end } = getTransitionClasses('enter');
          $el.show();
          $el.addClass(`${base} ${start}`.trim());
          void $el[0]!.offsetHeight; // force reflow
          $el.removeClass(start).addClass(end);
          transitioning = true;
          $el.one('transitionend', () => {
            $el.removeClass(`${base} ${end}`.trim());
            transitioning = false;
          });
          setTimeout(() => { if (transitioning) { $el.removeClass(`${base} ${end}`.trim()); transitioning = false; } }, 5000);
        } else {
          const { base, start, end } = getTransitionClasses('leave');
          $el.addClass(`${base} ${start}`.trim());
          void $el[0]!.offsetHeight;
          $el.removeClass(start).addClass(end);
          transitioning = true;
          $el.one('transitionend', () => {
            $el.hide().removeClass(`${base} ${end}`.trim());
            transitioning = false;
          });
          setTimeout(() => { if (transitioning) { $el.hide().removeClass(`${base} ${end}`.trim()); transitioning = false; } }, 5000);
        }
      }),
    );
  },
```

**Step 2: Add data-teleport directive**

```ts
  teleport($el, { expression }, scope, disposeList) {
    const el = $el[0];
    if (!el || !(el instanceof HTMLTemplateElement)) {
      console.warn(`[JQC] data-teleport must be on a <template> element`);
      return;
    }

    const targetSelector = expression;
    const $target = $(targetSelector);
    if ($target.length === 0) {
      console.warn(`[JQC] data-teleport: target "${targetSelector}" not found`);
      return;
    }

    const fragment = el.content.cloneNode(true) as DocumentFragment;
    const $content = $(fragment.children as unknown as HTMLElement[]);
    $target.append($content);
    $el.remove();

    // Process directives on teleported content
    const childDisposers: Array<() => void> = [];
    $content.each(function () {
      processElRecursive($(this), scope, childDisposers);
    });

    disposeList.push(() => {
      for (const d of childDisposers) d();
      $content.remove();
    });
  },
```

**Step 3: Add 'transition', 'teleport' to directive name handling**

Update `parseDirectives` to recognize `data-transition:*` and `data-teleport` attributes. The `transition` entries are read by the `show` processor, not as standalone directives. `teleport` is a standalone directive.

**Step 4: Commit**

```bash
git add directives.ts
git commit -m "feat: add data-transition, data-teleport directives"
```

---

## Phase 3 — Component Model (Revised: 3-Tier Architecture)

### Task 7: data-scope directive + scope registry (Tier 1 & 2)

**Files:**
- Modify: `directives.ts`

This is the centerpiece of the revised component model. `data-scope` replaces the need for verbose `defineHeadless()` in most cases.

**Step 1: Add scope registry**

Add a scope factory registry alongside the existing component registry:

```ts
// ─────────────────────────────────────────────
// Scope Registry (Alpine.data-style)
// ─────────────────────────────────────────────

type ScopeFactory = ($el: JQuery, $refs: Record<string, JQuery>, initialData?: Record<string, any>) => Scope;
const _scopeRegistry = new Map<string, ScopeFactory>();

/**
 * Register a named scope factory (Tier 2 components).
 * Like Alpine.data() — just a function that returns a reactive scope.
 *
 * ```ts
 * jqc.scope('dropdown', ($el) => ({
 *   open: signal(false),
 *   toggle() { this.open.value = !this.open.value; },
 *   close() { this.open.value = false; },
 * }));
 * ```
 */
function registerScope(name: string, factory: ScopeFactory): void {
  _scopeRegistry.set(name, factory);
}
```

**Step 2: Add data-scope directive processor**

Add to the directive processors section:

```ts
// ─────────────────────────────────────────────
// data-scope — Alpine.js-style inline/named scopes
// ─────────────────────────────────────────────

function processScope($el: JQuery, scopeExpr: string): AttachInstance {
  const el = $el[0];
  if (el.hasAttribute('data-jqc-attached')) {
    return { scope: {} as Scope, $refs: {}, destroy: () => {} };
  }

  // Collect refs within this scope (stop at nested data-scope boundaries)
  const $refs: Record<string, JQuery> = {};
  $el.find('[data-ref]').each((_, refEl) => {
    // Don't collect refs from nested scopes
    const closestScope = $(refEl).closest('[data-scope]')[0];
    if (closestScope === el) {
      $refs[refEl.getAttribute('data-ref')!] = $(refEl);
    }
  });

  let scope: Scope;

  // Parse data-props for initial data
  const propsAttr = el.getAttribute('data-props');
  let initialData: Record<string, any> | undefined;
  if (propsAttr) {
    try { initialData = JSON.parse(propsAttr); } catch { /* ignore */ }
  }

  // Check: is it a named scope (registered factory) or inline expression?
  const factory = _scopeRegistry.get(scopeExpr);
  if (factory) {
    // Tier 2: Named scope — call the factory
    scope = factory($el, $refs, initialData);
  } else {
    // Tier 1: Inline scope — evaluate as object expression
    // e.g. data-scope="{ count: 0, name: 'hello' }"
    try {
      const fn = new Function(`return(${scopeExpr})`);
      const raw = fn();
      // Auto-wrap primitive values in signals
      scope = {} as Scope;
      for (const [key, val] of Object.entries(raw)) {
        if (val instanceof Signal || val instanceof Computed) {
          (scope as any)[key] = val;
        } else if (typeof val === 'function') {
          (scope as any)[key] = val;
        } else {
          // Auto-wrap in signal for reactivity
          (scope as any)[key] = signal(val);
        }
      }
    } catch (e) {
      console.error(`[JQC] data-scope: invalid expression "${scopeExpr}"`, e);
      scope = {} as Scope;
    }
  }

  // Merge initial data from data-props
  if (initialData) {
    for (const [key, val] of Object.entries(initialData)) {
      const existing = (scope as any)[key];
      if (existing instanceof Signal) {
        existing.value = val;
      }
    }
  }

  // Create the scope proxy for expression evaluation
  const proxy = createScopeProxy(scope, $el, {
    $el, $refs,
    $nextTick: nextTick,
  });

  // Process all directives within this scope
  const cleanups: (() => void)[] = [];
  processDirectives($el, scope, proxy, cleanups);

  el.setAttribute('data-jqc-attached', 'true');
  el.removeAttribute('data-cloak');

  return {
    scope,
    $refs,
    destroy() {
      for (const fn of cleanups) fn();
      el.removeAttribute('data-jqc-attached');
    },
  };
}
```

**Step 3: Wire data-scope into boot/attach flow**

Update `boot()` and add auto-scanning for `data-scope` elements:

```ts
/** Boot all [data-scope] elements on the page or within a container */
export function bootScopes(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
  const instances: AttachInstance[] = [];
  $(root).find('[data-scope]:not([data-jqc-attached])').each((_, el) => {
    const expr = el.getAttribute('data-scope');
    if (expr) {
      instances.push(processScope($(el), expr));
    }
  });
  return instances;
}
```

**Step 4: Export the scope API as jqc namespace**

```ts
// Public API for scope registration
export const jqc = {
  scope: registerScope,
  bootScopes,
};
```

**Step 5: Commit**

```bash
git add directives.ts
git commit -m "feat: add data-scope directive, scope registry, Tier 1/2 component model"
```

---

### Task 8: ctx.use(), reactive props, cssVar()

**Files:**
- Modify: `core.ts`

**Step 1: Add ctx.use()**

Add to the `ComponentContext` class:

```ts
  /**
   * Use a composable — a function that receives this context
   * and can register effects, hooks, etc. Everything auto-disposes
   * when the component is destroyed.
   *
   * ```ts
   * function useLocalStorage<T>(ctx: ComponentContext<any>, key: string, initial: T) {
   *   const state = ctx.signal(initial);
   *   ctx.hook('mounted', () => {
   *     const saved = localStorage.getItem(key);
   *     if (saved) state.value = JSON.parse(saved);
   *   });
   *   ctx.effect(() => localStorage.setItem(key, JSON.stringify(state.value)));
   *   return state;
   * }
   *
   * setup(ctx) {
   *   const theme = ctx.use(useLocalStorage, 'theme', 'light');
   * }
   * ```
   */
  use<T>(composable: (ctx: ComponentContext<S>) => T): T {
    return composable(this);
  }
```

**Step 2: Add reactive props system**

Add a `_props` field and `props` getter to ComponentContext:

```ts
  private _props: Record<string, Signal<any>> = {};

  /** Reactive props — each prop is a Signal. */
  get props(): Record<string, Signal<any>> {
    return this._props;
  }

  /** @internal — set up props from definition */
  _initProps(defs: Record<string, PropDef>, initialValues?: Record<string, any>): void {
    for (const [name, def] of Object.entries(defs)) {
      let value = initialValues?.[name] ?? def.default;
      if (def.required && value === undefined) {
        console.warn(`[JQC:${this.uid}] Required prop "${name}" is missing`);
      }
      if (def.validate && value !== undefined && !def.validate(value)) {
        console.warn(`[JQC:${this.uid}] Prop "${name}" failed validation`);
        value = def.default;
      }
      this._props[name] = signal(value);
    }
  }
```

Add `PropDef` type:

```ts
export interface PropDef {
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  default?: any;
  required?: boolean;
  validate?: (value: any) => boolean;
}
```

Update `SignalComponentOptions` to include `props`:

```ts
export interface SignalComponentOptions<S extends object> {
  name: string;
  render?: string | ((ctx: ComponentContext<S>) => string);
  styles?: { scope: string; inject(): void } | ((scopeClass: string) => string);
  setup: (ctx: ComponentContext<S>) => void;
  middleware?: Middleware<S>[];
  /** Reactive props definition */
  props?: Record<string, PropDef>;
}
```

Update `define()` to handle props — in the `mount()` method, after creating ctx:
```ts
if (options.props) {
  ctx._initProps(options.props, initialProps as Record<string, any>);
}
```

Update `ComponentInstance` to add `setProps`:

```ts
export interface ComponentInstance<S extends object> {
  readonly ctx: ComponentContext<S>;
  getState(): Readonly<S>;
  destroy(): void;
  on(event: string, fn: (...args: any[]) => void): () => void;
  /** Update reactive props externally */
  setProps(patch: Record<string, any>): void;
}
```

In define's mount return:
```ts
setProps: (patch: Record<string, any>) => {
  for (const [key, value] of Object.entries(patch)) {
    const prop = ctx.props[key];
    if (prop) prop.value = value;
  }
},
```

**Step 3: Add cssVar() — reactive CSS custom properties**

Add to ComponentContext:

```ts
  /**
   * Bind a reactive value to a CSS custom property on the root element.
   * The property updates automatically when the getter's dependencies change.
   *
   * ```ts
   * ctx.cssVar('--count-color', () => count.value > 10 ? 'red' : 'green');
   * ctx.cssVar('--progress', () => `${progress.value}%`);
   * ```
   *
   * CSS references these normally:
   * ```css
   * .counter { color: var(--count-color); }
   * .bar { width: var(--progress); }
   * ```
   */
  cssVar(name: string, getter: () => string): void {
    this.effect(() => {
      this.$root[0].style.setProperty(name, getter());
    });
  }
```

**Step 4: Commit**

```bash
git add core.ts
git commit -m "feat: add ctx.use(), reactive props, setProps(), cssVar()"
```

---

### Task 9: defineAsync()

**Files:**
- Modify: `core.ts`

**Step 1: Add defineAsync**

```ts
/**
 * Options for async component loading.
 */
export interface AsyncComponentOptions {
  /** Loader function that returns a Promise resolving to a ComponentDefinition */
  loader: () => Promise<ComponentDefinition<any>>;
  /** Optional: render loading state HTML */
  loading?: () => string;
  /** Optional: render error state HTML */
  error?: (err: Error) => string;
  /** Optional: timeout in ms before showing error (default: 30000) */
  timeout?: number;
}

/**
 * Define a lazily-loaded component.
 *
 * ```ts
 * const HeavyEditor = defineAsync({
 *   loader: () => import('./editor').then(m => m.Editor),
 *   loading: () => '<div class="skeleton">Loading...</div>',
 *   error: (err) => `<div class="error">Failed: ${err.message}</div>`,
 *   timeout: 5000,
 * });
 *
 * HeavyEditor.mount($('#editor'));
 * ```
 */
export function defineAsync(options: AsyncComponentOptions): ComponentDefinition<{}> {
  return {
    name: `async-${++_uidSeq}`,
    mount($root, initialProps) {
      const ctx = new ComponentContext<{}>($root, uid('async'));

      if (options.loading) {
        $root.html(options.loading());
      }

      let timedOut = false;
      let mounted: ComponentInstance<any> | null = null;

      const timeoutMs = options.timeout ?? 30000;
      const timer = setTimeout(() => {
        timedOut = true;
        if (!mounted && options.error) {
          $root.html(options.error(new Error('Component load timed out')));
        }
      }, timeoutMs);

      options.loader().then(
        (def) => {
          clearTimeout(timer);
          if (timedOut) return;
          $root.empty();
          mounted = def.mount($root, initialProps);
        },
        (err) => {
          clearTimeout(timer);
          if (timedOut) return;
          const error = err instanceof Error ? err : new Error(String(err));
          if (options.error) {
            $root.html(options.error(error));
          } else {
            console.error(`[JQC] Async component failed to load:`, error);
          }
        },
      );

      return {
        ctx,
        getState: () => ({} as {}),
        destroy: () => {
          clearTimeout(timer);
          mounted?.destroy();
          ctx._destroy();
        },
        on: (event, fn) => ctx.listen(event, fn),
        setProps: (patch) => mounted?.setProps?.(patch),
      };
    },
  };
}
```

**Step 2: Commit**

```bash
git add core.ts
git commit -m "feat: add defineAsync() for lazy component loading"
```

---

### Task 10: Enhanced Registry

**Files:**
- Modify: `directives.ts`

**Step 1: Create a Registry class**

Replace the current flat `_registry` map and `register`/`boot` functions with a proper Registry that supports both scopes (Tier 2) and full components (Tier 3):

```ts
// ─────────────────────────────────────────────
// Enhanced Component Registry
// ─────────────────────────────────────────────

class Registry {
  private _components = new Map<string, (() => Scope) | ComponentDefinition<any>>();
  private _observer: MutationObserver | null = null;
  private _instances: AttachInstance[] = [];

  /** Register a scope factory (Tier 2) */
  scope(name: string, factory: ScopeFactory): void {
    _scopeRegistry.set(name, factory);
  }

  /** Register a full component definition (Tier 3) */
  component(name: string, def: ComponentDefinition<any>): void {
    this._components.set(name, def);
  }

  /** Register all components under a namespace */
  componentAll(namespace: string, components: Record<string, ComponentDefinition<any>>): void {
    for (const [name, def] of Object.entries(components)) {
      this._components.set(`${namespace}/${name}`, def);
    }
  }

  /** Register a setup function (backward compat with old register()) */
  register(name: string, setup: (() => Scope) | ComponentDefinition<any>): void {
    this._components.set(name, setup);
  }

  /** Get a registered component */
  get(name: string): (() => Scope) | ComponentDefinition<any> | undefined {
    return this._components.get(name);
  }

  /** Auto-mount all [data-jqc] and [data-scope] elements within root */
  boot(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
    const instances: AttachInstance[] = [];

    // Mount data-scope elements (Tier 1 & 2)
    $(root).find('[data-scope]:not([data-jqc-attached])').each((_, el) => {
      const expr = el.getAttribute('data-scope');
      if (expr) instances.push(processScope($(el), expr));
    });

    // Mount data-jqc elements (Tier 3 / legacy)
    $(root).find('[data-jqc]:not([data-jqc-attached])').each((_, el) => {
      const instance = this._mountElement(el);
      if (instance) instances.push(instance);
    });

    this._instances.push(...instances);
    return instances;
  }

  /** Auto-mount elements with data-state (hydration mode) */
  hydrate(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
    const instances: AttachInstance[] = [];
    $(root).find('[data-state]:not([data-jqc-attached])').each((_, el) => {
      const scopeExpr = el.getAttribute('data-scope');
      const jqcName = el.getAttribute('data-jqc');
      if (scopeExpr) {
        instances.push(processScope($(el), scopeExpr));
      } else if (jqcName) {
        const instance = this._mountElement(el, true);
        if (instance) instances.push(instance);
      }
    });
    this._instances.push(...instances);
    return instances;
  }

  /** Watch for dynamically added elements */
  observe(root: HTMLElement | Document = document): void {
    if (this._observer) return;
    this._observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of Array.from(mutation.addedNodes)) {
          if (node instanceof HTMLElement) {
            // Check data-scope
            if (node.hasAttribute('data-scope') && !node.hasAttribute('data-jqc-attached')) {
              const expr = node.getAttribute('data-scope');
              if (expr) this._instances.push(processScope($(node), expr));
            }
            // Check data-jqc
            if (node.hasAttribute('data-jqc') && !node.hasAttribute('data-jqc-attached')) {
              const instance = this._mountElement(node);
              if (instance) this._instances.push(instance);
            }
            // Check descendants
            node.querySelectorAll?.('[data-scope]:not([data-jqc-attached]), [data-jqc]:not([data-jqc-attached])').forEach(child => {
              const el = child as HTMLElement;
              const scopeExpr = el.getAttribute('data-scope');
              const jqcName = el.getAttribute('data-jqc');
              if (scopeExpr) {
                this._instances.push(processScope($(el), scopeExpr));
              } else if (jqcName) {
                const instance = this._mountElement(el);
                if (instance) this._instances.push(instance);
              }
            });
          }
        }
      }
    });
    this._observer.observe(root instanceof Document ? root.body : root, { childList: true, subtree: true });
  }

  /** Stop watching for new elements */
  disconnect(): void {
    this._observer?.disconnect();
    this._observer = null;
  }

  /** Destroy all mounted instances */
  destroyAll(): void {
    for (const instance of this._instances) instance.destroy();
    this._instances = [];
  }

  private _mountElement(el: HTMLElement, isHydration = false): AttachInstance | null {
    const name = el.getAttribute('data-jqc');
    if (!name) return null;

    const entry = this._components.get(name);
    if (!entry) {
      console.warn(`[JQC] registry: no component "${name}"`);
      return null;
    }

    const propsAttr = el.getAttribute('data-props');
    let props: Record<string, any> | undefined;
    if (propsAttr) {
      try { props = JSON.parse(propsAttr); } catch { console.warn(`[JQC] Invalid data-props JSON on "${name}"`); }
    }

    let initialState: Record<string, any> | undefined;
    if (isHydration) {
      const stateAttr = el.getAttribute('data-state');
      if (stateAttr) {
        try { initialState = JSON.parse(stateAttr); } catch { console.warn(`[JQC] Invalid data-state JSON on "${name}"`); }
      }
    }

    if (typeof entry === 'function' && !('mount' in entry)) {
      return attach(el, entry as () => Scope);
    } else {
      const def = entry as ComponentDefinition<any>;
      const instance = def.mount($(el), { ...props, ...initialState });
      return {
        scope: {} as Scope,
        $refs: {},
        destroy: () => instance.destroy(),
      };
    }
  }
}

export const registry = new Registry();
```

**Step 2: Update existing register() and boot() for backward compat**

```ts
/** @deprecated Use registry.register() or registry.scope() */
export function register(name: string, setup: () => Scope): void {
  registry.register(name, setup);
}

/** @deprecated Use registry.boot() */
export function boot(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
  return registry.boot(root);
}
```

**Step 3: Commit**

```bash
git add directives.ts
git commit -m "feat: enhanced registry with scopes, namespacing, observe(), data-props"
```

---

### Task 11: CSS Upgrade — Adoptable Stylesheets

**Files:**
- Modify: `template.ts`

**Step 1: Upgrade style injection to use adoptable stylesheets**

Replace the current `<style>` tag injection with `CSSStyleSheet` API where supported:

```ts
const _sheetMap = new Map<string, CSSStyleSheet>();

// In the css`` tagged template inject() method:
inject() {
  if (_injectedCSS.has(id)) return;
  _injectedCSS.add(id);

  if ('adoptedStyleSheets' in document && typeof CSSStyleSheet === 'function') {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(scopedCSS);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      _sheetMap.set(id, sheet);
      return;
    } catch {
      // Fall through to <style> tag fallback
    }
  }
  // Fallback for older browsers
  $('head').append(`<style data-jqc-css="${id}">${scopedCSS}</style>`);
}
```

The API remains unchanged — `css`` `.inject()` works exactly as before. This is a transparent internal upgrade.

**Step 2: Commit**

```bash
git add template.ts
git commit -m "feat: upgrade css\`\` injection to adoptable stylesheets with fallback"
```

---

### Task 12: Hydration Support

**Files:**
- Create: `hydrate.ts`

**Step 1: Create hydrate.ts**

```ts
/**
 * JQC Hydration — Attach reactivity to server-rendered DOM.
 *
 * The server renders HTML with data attributes. The client "hydrates"
 * by reading data-state and attaching signals, effects, and events
 * WITHOUT re-rendering the DOM.
 *
 * ```html
 * <!-- Server-rendered -->
 * <div data-scope="counter" data-state='{"count":42}' data-cloak>
 *   <span data-text="count">42</span>
 *   <button data-on:click="count++">+</button>
 * </div>
 * ```
 *
 * ```ts
 * // Auto-hydrate: registry reads data-state and passes to scope factory
 * registry.hydrate();
 *
 * // Manual hydrate for custom setup:
 * hydrate('#counter', (ctx, state) => {
 *   const count = ctx.signal(state.count);
 *   ctx.effect(() => ctx.$refs.value.text(count.value));
 *   ctx.on('click', '[data-ref="inc"]', () => count.update(n => n + 1));
 * });
 * ```
 */

import { ComponentContext, type ComponentInstance } from './core';

let _hydrateSeq = 0;

export interface HydrateInstance {
  readonly ctx: ComponentContext<any>;
  destroy(): void;
}

/**
 * Hydrate a server-rendered element.
 * Reads data-state from the element, passes it to the setup function.
 * Does NOT modify the DOM — just attaches reactivity.
 */
export function hydrate<T extends Record<string, any> = Record<string, any>>(
  selectorOrEl: string | JQuery | HTMLElement,
  setup: (ctx: ComponentContext<any>, state: T) => void,
): HydrateInstance {
  const $root = $(selectorOrEl as any);
  if ($root.length === 0) {
    throw new Error(`[JQC] hydrate(): no element found for "${selectorOrEl}"`);
  }

  const stateAttr = $root.attr('data-state');
  let initialState: T = {} as T;
  if (stateAttr) {
    try {
      initialState = JSON.parse(stateAttr);
    } catch (e) {
      console.warn(`[JQC] hydrate(): invalid data-state JSON`, e);
    }
  }

  const ctx = new ComponentContext<any>($root, `hydrate-${++_hydrateSeq}`);

  ctx._runHook('beforeMount');

  try {
    setup(ctx, initialState);
  } catch (err) {
    ctx._handleError(err);
  }

  $root.removeAttr('data-cloak');
  $root.attr('data-jqc-attached', 'true');

  ctx._markMounted();
  ctx._runHook('mounted');

  return {
    ctx,
    destroy: () => ctx._destroy(),
  };
}
```

**Step 2: Commit**

```bash
git add hydrate.ts
git commit -m "feat: add hydrate() for server-rendered DOM"
```

---

## Phase 4 — Polish

### Task 13: Update index.ts exports

**Files:**
- Modify: `index.ts`

**Step 1: Add new exports**

Add to the existing barrel exports in index.ts:

```ts
// ── Reactivity (new) ──
export {
  watch,
  nextTick,
  type WatchOptions,
} from './reactivity';

// ── Async ──
export {
  resource,
  type Resource,
  type ResourceState,
} from './async';

// ── Core (new additions) ──
export {
  defineAsync,
  type PropDef,
  type AsyncComponentOptions,
} from './core';

// ── Directives (new) ──
export {
  registry,
  jqc,
} from './directives';

// ── Hydration ──
export {
  hydrate,
  type HydrateInstance,
} from './hydrate';
```

**Step 2: Commit**

```bash
git add index.ts
git commit -m "feat: update barrel exports with all new APIs"
```

---

### Task 14: Update examples.ts

**Files:**
- Modify: `examples.ts`

**Step 1: Add examples for all 3 tiers and new features**

Append new example sections to examples.ts covering:
- **Tier 1**: Inline data-scope (counter, search filter, toggle)
- **Tier 2**: Named scope (dropdown, tabs, accordion)
- **Tier 3**: Full define() with ctx.use(), props, cssVar()
- Expression evaluation in directives
- data-if / data-for usage
- Enhanced event modifiers (.outside, .debounce, key modifiers)
- watch() / nextTick() / resource()
- defineAsync
- Registry with namespacing
- Hydration

Each example follows the existing pattern: export a function or component definition with JSDoc HTML comments showing the corresponding HTML.

**Step 2: Commit**

```bash
git add examples.ts
git commit -m "feat: add examples for 3-tier model and all new features"
```

---

### Task 15: Update README.md

**Files:**
- Modify: `README.md`

**Step 1: Add 3-tier component model section**

Document the 3 tiers with examples:
- Tier 1: Inline data-scope (zero JS)
- Tier 2: Named scope (one function via jqc.scope())
- Tier 3: Full component (define() for complex cases)
- When to use each tier

**Step 2: Add CSS philosophy section**

- Global CSS is the default, scoped CSS is opt-in
- How css`` works and when to use it
- CSS custom properties for theming
- Tailwind compatibility

**Step 3: Add new feature sections**

- Expression evaluation
- data-if, data-for, data-transition, data-teleport
- Enhanced event/val modifiers
- watch() / nextTick() / resource()
- Composables (ctx.use)
- Reactive props
- defineAsync
- Registry + auto-discover + observe
- Server hydration
- Updated "What's Borrowed From Where" table

**Step 4: Update file structure and architecture diagram**

**Step 5: Commit**

```bash
git add README.md
git commit -m "docs: update README with 3-tier model, CSS philosophy, all new features"
```

---

## Summary

| Phase | Tasks | Files |
|---|---|---|
| 1. Foundation | Expression engine, watch/nextTick, resource, store fixes | directives.ts, reactivity.ts, async.ts (new), stores.ts |
| 2. Directives | data-if/for, modifiers, transitions, teleport | directives.ts |
| 3. Component Model | data-scope, ctx.use/props/cssVar, defineAsync, registry, CSS upgrade, hydration | directives.ts, core.ts, template.ts, hydrate.ts (new) |
| 4. Polish | Exports, examples, docs | index.ts, examples.ts, README.md |

**Total new files:** 2 (async.ts, hydrate.ts)
**Total modified files:** 8 (reactivity.ts, stores.ts, directives.ts, core.ts, template.ts, index.ts, examples.ts, README.md)
