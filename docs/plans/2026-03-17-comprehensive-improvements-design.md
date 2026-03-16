# JQC Comprehensive Improvements Design

Date: 2026-03-17
Status: Approved

## Overview

Comprehensive improvement pass for JQC based on analysis of Alpine.js, Solid.js, Vue 3, and Svelte 5. Four pillars: expression evaluation, reactivity primitives, enhanced directives, and component authoring power.

## Analog Comparison

| Feature | Alpine.js | Solid.js | Vue 3 | Svelte 5 | JQC Current | JQC After |
|---|---|---|---|---|---|---|
| Expression evaluation | Full JS | N/A (JSX) | Full JS | Compiler | Key lookup only | Full JS |
| Conditional DOM | x-if | `<Show>` | v-if | {#if} | data-show only | data-if |
| List rendering | x-for | `<For>` | v-for | {#each} | each() JS only | data-for + each() |
| Watchers | $watch | on() | watch() | $effect | effect() only | watch() + effect() |
| Async data | x-init + fetch | createResource | composables | $effect | manual | resource() |
| nextTick | $nextTick | N/A | nextTick() | tick() | none | nextTick() |
| Transitions | x-transition | N/A | `<Transition>` | transition: | ctx.transition() | data-transition |
| Teleport | x-teleport | Portal | `<Teleport>` | N/A | none | data-teleport |
| Event modifiers | 12+ modifiers | N/A | 10+ modifiers | inline calls | 3 modifiers | 15+ modifiers |
| Two-way modifiers | .lazy .debounce .throttle | N/A | .lazy .number .trim | bind: | none | .lazy .debounce .number .trim |
| Composables | N/A | hooks pattern | use* pattern | functions | ad hoc | ctx.use() |
| Typed events | N/A | N/A | defineEmits | N/A | untyped | typed generics |
| Async components | N/A | lazy() | defineAsyncComponent | N/A | none | defineAsync() |

---

## Section 1: Expression Evaluation Engine

### Problem
`resolve()` in directives.ts only does dot-path key lookup. `data-show="isNegative"` works, but `data-show="count > 0"` does not.

### Design
Add `evaluate()` function using `new Function()` with scope context:

```ts
const _exprCache = new Map<string, Function>();

function evaluate(scope: Scope, expr: string): any {
  // Fast path: plain identifier (backward compatible)
  if (/^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/.test(expr)) {
    return resolve(scope, expr);
  }

  // Compile and cache expression
  let fn = _exprCache.get(expr);
  if (!fn) {
    fn = new Function('$scope', `with($scope) { return (${expr}); }`);
    _exprCache.set(expr, fn);
  }

  return fn(scope);
}
```

The scope proxy auto-unwraps signals when accessed, so `count` in an expression reads `count.value` transparently.

### Scope Proxy
Wrap the scope in a Proxy that:
- Unwraps Signal/Computed on property access (for auto-tracking in effects)
- Provides `$refs`, `$el`, `$emit`, `$nextTick` magic properties
- Falls through to raw value for functions (methods)

```ts
function createScopeProxy(scope: Scope, $el: JQuery, extras: Record<string, any>): any {
  return new Proxy(scope, {
    get(target, prop: string) {
      if (prop in extras) return extras[prop];
      const val = target[prop];
      if (val instanceof Signal) return val.value;
      if (val instanceof Computed) return val.value;
      return val;
    },
    set(target, prop: string, value) {
      const existing = target[prop];
      if (existing instanceof Signal) {
        existing.value = value;
        return true;
      }
      target[prop] = value;
      return true;
    },
  });
}
```

### Files Changed
- `directives.ts`: Replace `resolve()` calls with `evaluate()`, add scope proxy

---

## Section 2: Reactivity Improvements

### 2a. watch()

```ts
export interface WatchOptions {
  immediate?: boolean;  // fire on creation (default: false)
  once?: boolean;       // auto-stop after first trigger
  flush?: 'sync' | 'pre' | 'post';  // when to run callback
}

export function watch<T>(
  source: Signal<T> | (() => T) | Array<Signal<any> | (() => any)>,
  callback: (newVal: any, oldVal: any) => void,
  options?: WatchOptions,
): () => void;
```

Implementation: wraps `effect()` with old-value tracking, conditional immediate execution, and once auto-dispose.

### 2b. nextTick()

```ts
let _tickPromise: Promise<void> | null = null;
let _tickResolve: (() => void) | null = null;

export function nextTick(): Promise<void> {
  if (!_tickPromise) {
    _tickPromise = new Promise(resolve => {
      _tickResolve = resolve;
      queueMicrotask(() => {
        _tickResolve?.();
        _tickPromise = null;
        _tickResolve = null;
      });
    });
  }
  return _tickPromise;
}
```

### 2c. resource()

```ts
export interface Resource<T> {
  readonly data: Signal<T | undefined>;
  readonly loading: Signal<boolean>;
  readonly error: Signal<Error | null>;
  readonly state: Signal<'idle' | 'loading' | 'ready' | 'error'>;
  refetch(): void;
  mutate(value: T): void;
}

export function resource<T>(fetcher: () => Promise<T>): Resource<T>;
export function resource<T, S>(
  source: Signal<S> | (() => S),
  fetcher: (source: S) => Promise<T>,
): Resource<T>;
```

Implementation: wraps an effect that watches the source signal. On source change, cancels any in-flight request (via AbortController), sets loading, runs fetcher, sets data or error.

### 2d. Fix derived store subscribe()

Current broken code: sets up a listener Set but never drives it from the computed. Fix by adding an effect that calls listeners:

```ts
subscribe(sub: Subscriber<T>): Unsubscribe {
  const listeners = new Set<Subscriber<T>>();
  listeners.add(sub);
  sub(_computed.peek());
  const dispose = effect(() => {
    const val = _computed.value;
    for (const fn of listeners) fn(val);
  });
  return () => { listeners.delete(sub); if (listeners.size === 0) dispose(); };
}
```

### 2e. Better produce()

Replace shallow clone with recursive clone-on-write:

```ts
export function produce<T extends Record<string, any> | any[]>(
  recipe: (draft: T) => void,
): (value: T) => T {
  return (value: T) => {
    const draft = deepClone(value);
    recipe(draft);
    return draft;
  };
}

function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(deepClone) as T;
  const clone = {} as T;
  for (const key of Object.keys(obj)) {
    (clone as any)[key] = deepClone((obj as any)[key]);
  }
  return clone;
}
```

### Files Changed
- `reactivity.ts`: Add watch(), nextTick()
- `stores.ts`: Fix derived subscribe(), improve produce()
- New file `async.ts`: resource()

---

## Section 3: Enhanced Directives

### 3a. data-if

```html
<template data-if="expression">
  <div>Single root child, added/removed from DOM</div>
</template>
```

Implementation: register `if` directive processor. Uses expression evaluation. Creates/destroys the inner element reactively. Must be on `<template>` tag.

### 3b. data-for

```html
<template data-for="item in items" data-key="item.id">
  <li data-text="item.name"></li>
</template>
```

Implementation: register `for` directive processor. Parses the `item in items` expression. Uses `each()` engine internally. Creates child scopes with loop variables.

### 3c. Enhanced event modifiers

New modifiers for `data-on:event`:

| Modifier | Behavior |
|---|---|
| `.outside` | Fire only when click is outside the element |
| `.window` | Listen on window instead of element |
| `.document` | Listen on document instead of element |
| `.self` | Fire only if event.target === element |
| `.debounce.{ms}` | Debounce handler (default 250ms) |
| `.throttle.{ms}` | Throttle handler (default 250ms) |
| `.enter` | Only on Enter key |
| `.escape` | Only on Escape key |
| `.space` | Only on Space key |
| `.tab` | Only on Tab key |
| `.arrow-up` | Only on ArrowUp key |
| `.arrow-down` | Only on ArrowDown key |
| `.shift` | Only with Shift held |
| `.ctrl` | Only with Ctrl held |
| `.alt` | Only with Alt held |
| `.meta` | Only with Meta/Cmd held |

### 3d. Enhanced data-val modifiers

| Modifier | Behavior |
|---|---|
| `.lazy` | Listen on `change` instead of `input` |
| `.debounce.{ms}` | Debounce signal updates (default 250ms) |
| `.number` | Always coerce to number |
| `.trim` | Trim whitespace |

### 3e. data-transition

Works with `data-show`. Two modes:

1. **Bare** `data-transition` — default fade+scale animation
2. **Custom classes** — `data-transition:enter`, `data-transition:enter-start`, `data-transition:enter-end`, `data-transition:leave`, `data-transition:leave-start`, `data-transition:leave-end`

Implementation: modify the `show` directive processor to check for sibling `data-transition*` attributes. When present, use CSS class transitions instead of `.toggle()`.

### 3f. data-teleport

```html
<template data-teleport="body">
  <div class="modal">Teleported content</div>
</template>
```

Implementation: moves the inner element to the target selector. Maintains the reactive scope of the parent component.

### 3g. data-cloak

```html
<div data-jqc="counter" data-cloak>...</div>
```

`attach()` and `boot()` remove `data-cloak` after initialization. User adds CSS: `[data-cloak] { display: none !important; }`.

### 3h. data-ignore

```html
<div data-ignore>
  <!-- JQC skips this entire subtree -->
</div>
```

The directive scanner checks for `data-ignore` and skips all children.

### Files Changed
- `directives.ts`: All new directive processors, expression evaluation integration, scope proxy, modifier parsing

---

## Section 4: CSS Philosophy & Strategy

Based on research across Alpine.js, Stimulus, HTMX, Lit, Svelte, Vue, Tailwind, and Web Components:

### Principle: Global CSS by Default, Scoped CSS Opt-In

Every no-build-step framework (Alpine, Stimulus, HTMX, Petite-Vue) uses global CSS. Scoped CSS only works well with a compiler (Svelte, Vue SFC). Shadow DOM scoping (Lit) breaks jQuery traversal. JQC follows the same pattern.

| CSS Approach | JQC Support | When to Use |
|---|---|---|
| Global `.css` files | First-class (default) | Most apps — BEM, Tailwind, any CSS framework |
| JQC `css`` ` scoped | Opt-in for reusable libs | Component libraries, design systems |
| CSS custom properties | Theming standard | Theme switching, design tokens |
| Tailwind utilities | Works alongside JQC | Teams already using Tailwind |

### 4a. Upgrade Style Injection to Adoptable Stylesheets

Replace `<style>` tag injection with `CSSStyleSheet` API (shared across instances, no DOM clutter):

```ts
// In template.ts — replace current <style> injection
inject() {
  if (_injectedCSS.has(id)) return;
  if ('adoptedStyleSheets' in document) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(scopedCSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    _sheetMap.set(id, sheet);
  } else {
    // Fallback for older browsers
    $('head').append(`<style data-jqc-css="${id}">${scopedCSS}</style>`);
  }
  _injectedCSS.add(id);
}
```

Benefits: one parsed CSSStyleSheet shared across all instances, cleaner `<head>`, easy removal.

### 4b. cssVar() — Reactive CSS Custom Properties

Inspired by Vue's `v-bind()` in CSS. Bind reactive state to CSS custom properties without re-injecting stylesheets:

```ts
// API
ctx.cssVar('--count-color', () => count.value > 10 ? 'red' : 'green');
ctx.cssVar('--progress', () => `${progress.value}%`);

// Implementation (on ComponentContext)
cssVar(name: string, getter: () => string): void {
  this.effect(() => {
    this.$root[0].style.setProperty(name, getter());
  });
}
```

CSS references these normally:
```css
.counter { color: var(--count-color); }
.bar { width: var(--progress); }
```

### 4c. CSS Custom Properties as Theming Standard

Replace theme value interpolation into CSS strings with CSS custom properties:

```ts
// Before (interpolated into CSS — requires re-injection to change theme)
css: (theme, scope) => `.${scope} button { background: ${theme.active}; }`

// After (CSS vars — theme switching is just changing properties)
css: (theme, scope) => `.${scope} { --active: ${theme.active}; }
  .${scope} button { background: var(--active); }`
```

### Files Changed
- `template.ts`: Adoptable stylesheets upgrade (internal, API unchanged)
- `core.ts`: Add `cssVar()` to ComponentContext

---

## Section 5: 3-Tier Component Model (Revised)

Research across Alpine.js, Van.js, Tonic, Petite-Vue, Stimulus, and others shows that the simplest component models win. The previous `defineHeadless()` pattern was too verbose for most use cases. JQC now provides **3 tiers of increasing complexity**:

### Design Principles (from research)
- **Alpine.js**: Simplest DX — plain objects as scope, global CSS, `x-data` + HTML
- **Van.js**: Ultra-minimal — functions returning DOM nodes, ~1KB
- **Tonic**: Thin Web Components — just `render()`, no ceremony
- **Petite-Vue**: Vue-like without build step — `v-scope` + plain functions
- **Stimulus**: Controllers with targets/values — global CSS, moderate ceremony

**Takeaway**: For most components, a plain function returning a reactive scope is all you need. Reserve the full `define()` API for genuinely complex components.

### Tier 1: Inline Scope (Zero JS)

For simple interactive elements. Expression engine evaluates everything:

```html
<!-- No JS file needed. Global CSS styles it. -->
<div data-scope="{ count: 0 }">
  <span data-text="count"></span>
  <button data-on:click="count++">+1</button>
</div>

<!-- With signals for fine-grained updates -->
<div data-scope="{ search: '', results: [] }">
  <input data-val="search" placeholder="Search...">
  <ul data-if="results.length > 0">
    <template data-for="item in results">
      <li data-text="item.name"></li>
    </template>
  </ul>
  <p data-if="search && results.length === 0">No results</p>
</div>
```

Implementation: `data-scope` parses the expression as a scope object. All child directives evaluate against this scope. The expression engine auto-wraps primitive values in signals.

### Tier 2: Named Scope (One Function)

For reusable components. Register a function that returns a reactive scope:

```ts
// dropdown.ts — one function, no class, no config object
import { signal } from 'jqc';

jqc.scope('dropdown', () => ({
  open: signal(false),
  toggle() { this.open.value = !this.open.value; },
  close() { this.open.value = false; },
}));
```

```html
<!-- HTML owns the structure, CSS is global -->
<nav data-scope="dropdown" class="dropdown">
  <button data-on:click="toggle()" class="dropdown-trigger">
    Menu <span data-text="open ? '▲' : '▼'"></span>
  </button>
  <ul data-show="open" data-on:click.outside="close()" class="dropdown-menu">
    <li><a href="/profile">Profile</a></li>
    <li><a href="/settings">Settings</a></li>
    <li><a href="/logout">Logout</a></li>
  </ul>
</nav>
```

```css
/* Global CSS — dropdown.css */
.dropdown { position: relative; }
.dropdown-trigger { padding: 8px 16px; }
.dropdown-menu { position: absolute; top: 100%; }
```

Key features:
- `jqc.scope(name, factory)` registers a scope factory (like Alpine.data())
- `data-scope="dropdown"` looks up the registered factory, calls it, uses the result as scope
- Scope functions receive `($el, $refs)` for jQuery access when needed
- The factory can accept initial data from `data-props` attribute

**With composables (ctx.use equivalent):**

```ts
// Reusable behavior
function useClickOutside(callback: () => void) {
  return ($el: JQuery) => {
    $(document).on('click.outside', (e) => {
      if (!$el[0].contains(e.target)) callback();
    });
    return () => $(document).off('click.outside');
  };
}

jqc.scope('dropdown', ($el) => {
  const open = signal(false);
  const cleanup = useClickOutside(() => open.value = false)($el);

  return {
    open,
    toggle() { open.value = !open.value; },
    destroy() { cleanup(); },
  };
});
```

### Tier 3: Full Component (define() for Complex Cases)

For library-grade components that need lifecycle hooks, middleware, scoped CSS, async loading, typed events:

```ts
const DataTable = define({
  name: 'data-table',
  props: {
    url: { type: 'string', required: true },
    pageSize: { type: 'number', default: 20 },
  },
  setup(ctx) {
    const data = resource(() => fetch(ctx.props.url.value));
    const page = ctx.use(usePagination(data, ctx.props.pageSize));
    const sort = ctx.use(useSorting(data));

    ctx.cssVar('--row-count', () => String(data.data.value?.length ?? 0));

    ctx.effect(() => {
      ctx.$refs.body.html(
        page.currentItems.value.map(row =>
          `<tr>${Object.values(row).map(v => `<td>${v}</td>`).join('')}</tr>`
        ).join('')
      );
    });

    ctx.on('click', '[data-sort]', (e) => {
      sort.toggleSort($(e.currentTarget).data('sort'));
    });
  },
});
```

`define()` stays for when you genuinely need:
- Lifecycle hooks (mounted, destroyed, etc.)
- Middleware (logger, persist, undoable, debounceRender, validate)
- Scoped CSS via `css`` ` tagged template
- Async component loading via `defineAsync()`
- Typed events, reactive props with validation
- ctx.use() composables with auto-cleanup

### 5a. ctx.use() — Scoped Composable Helper

```ts
class ComponentContext<S> {
  use<T>(composable: (ctx: ComponentContext<S>) => T): T {
    return composable(this);
  }
}
```

Composables receive ctx and can register effects, lifecycle hooks, etc. Everything auto-disposes when the component destroys.

### 5b. Reactive Props with Validation

```ts
interface PropDef {
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  default?: any;
  required?: boolean;
  validate?: (value: any) => boolean;
}
```

When `props` is defined, `define()` creates signals for each prop, validates on mount, applies defaults. Available as `ctx.props`. `ComponentInstance` gains `setProps(patch)` method.

### 5c. defineAsync() — Async Component Loading

```ts
export function defineAsync(options: {
  loader: () => Promise<ComponentDefinition<any>>;
  loading?: () => string;
  error?: (err: Error) => string;
  timeout?: number;
}): ComponentDefinition<{}>;
```

### 5d. Enhanced Registry with Namespacing

```ts
import { registry } from 'jqc';

// Register scopes (Tier 2)
registry.scope('dropdown', dropdownFactory);
registry.scope('tabs', tabsFactory);

// Register full components (Tier 3)
registry.component('ui/data-table', DataTable);
registry.component('ui/modal', ModalDef);

// Register a full library at once
registry.componentAll('ui', { dataTable: DataTable, modal: ModalDef });

// Auto-mount all on page
registry.boot();

// Auto-mount new elements added dynamically
registry.observe();  // MutationObserver for [data-scope] and [data-jqc]
registry.disconnect();
```

HTML with `data-props`:
```html
<div data-scope="dropdown" data-props='{"position": "bottom"}'>...</div>
<div data-jqc="ui/data-table" data-props='{"url": "/api/users", "pageSize": 25}'>...</div>
```

### 5e. Server-Rendered Hydration

```ts
// Server renders HTML with data-state:
// <div data-scope="counter" data-state='{"count": 42}'>
//   <span data-text="count">42</span>
//   <button data-on:click="count++">+</button>
// </div>

// Client: auto-hydrate reads data-state, attaches reactivity without re-render
registry.hydrate();

// Or hydrate a specific scope
hydrate('#counter', (scope, initialState) => ({
  count: signal(initialState.count),
}));
```

How `hydrate()` works:
1. Reads `data-state` from element, parses as JSON
2. Passes parsed state to scope factory as second argument
3. Does NOT modify DOM — server already rendered it
4. Just attaches signals, effects, and event listeners
5. Removes `data-cloak` if present

### 5f. Composable Behaviors (replaces compose())

Instead of the heavy `compose()` pattern, composables are just functions:

```ts
// behaviors/useDropdown.ts
export function useDropdown(ctx: ComponentContext<any>) {
  const open = signal(false);
  ctx.on('click', '[data-trigger]', () => open.update(v => !v));
  ctx.on('keydown', '[data-trigger]', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') open.value = false;
  });
  return { open };
}

// behaviors/useSearch.ts
export function useSearch(ctx: ComponentContext<any>, items: Signal<string[]>) {
  const query = signal('');
  const filtered = computed(() =>
    items.value.filter(i => i.toLowerCase().includes(query.value.toLowerCase()))
  );
  return { query, filtered };
}

// Combined — just call both
const SearchDropdown = define({
  name: 'search-dropdown',
  setup(ctx) {
    const { open } = ctx.use(useDropdown);
    const items = signal(['Apple', 'Banana', 'Cherry']);
    const { query, filtered } = ctx.use((c) => useSearch(c, items));
    // Wire UI...
  },
});
```

### Files Changed
- `directives.ts`: `data-scope` directive, scope registry, `jqc.scope()`, enhanced registry with namespacing, observe(), data-props parsing
- `core.ts`: ctx.use(), reactive props, typed events, defineAsync(), cssVar()
- `template.ts`: Adoptable stylesheets upgrade
- New file `hydrate.ts`: hydrate(), registry.hydrate()

---

## New Exports (index.ts additions)

```ts
// Reactivity
export { watch, nextTick } from './reactivity';

// Async
export { resource, type Resource } from './async';

// Core
export { defineAsync } from './core';

// Directives (enhanced)
export { registry } from './directives';

// Hydration
export { hydrate } from './hydrate';
```

---

## Implementation Order

### Phase 1 — Foundation
1. Expression evaluation engine (unlocks everything in directives)
2. watch() + nextTick() (reactivity primitives)
3. resource() (async data)
4. Fix derived store subscribe + better produce()

### Phase 2 — Directives
5. data-if + data-for (major directive gaps)
6. Enhanced event modifiers + data-val modifiers
7. data-transition + data-teleport + data-cloak + data-ignore

### Phase 3 — Component Model
8. data-scope directive + scope registry (Tier 1 & 2)
9. ctx.use() + reactive props + typed events (Tier 3 enhancements)
10. defineAsync() + enhanced registry with namespacing + observe()
11. CSS upgrades: adoptable stylesheets + cssVar()
12. Hydration support (hydrate(), data-state)

### Phase 4 — Polish
13. Update examples.ts with all 3 tiers + new patterns
14. Update README.md
15. Update index.ts exports

---

## New Files

| File | Purpose |
|---|---|
| `async.ts` | resource() async data primitive |
| `hydrate.ts` | Server hydration support |

## Modified Files

| File | Changes |
|---|---|
| `reactivity.ts` | watch(), nextTick() |
| `stores.ts` | Fix derived subscribe, better produce() |
| `directives.ts` | Expression engine, data-scope, scope registry, all new directives, enhanced modifiers, enhanced registry |
| `core.ts` | ctx.use(), props, typed events, defineAsync(), cssVar() |
| `template.ts` | Adoptable stylesheets upgrade, data-for integration |
| `index.ts` | New exports |
| `examples.ts` | Examples for all 3 tiers and new features |
