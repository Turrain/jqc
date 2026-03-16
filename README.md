# JQC — Signal-Based Component SDK for jQuery

Reactive components that *embrace* jQuery instead of fighting it.

HTML stays in `.html`. CSS stays scoped. JS wires up signals.
No virtual DOM. No diffing. No build step required.

```
npm install jqc
```

> Peer dep: jQuery ≥ 3.0

---

## The Idea

Most jQuery-to-React migrations fail because they're fighting the DOM.
JQC goes the other direction: keep the DOM, add reactivity.

```
Signal changes → subscribed effects re-run → jQuery patches exact nodes
```

No virtual DOM. No reconciler. A signal changed? The one effect that reads it
re-runs and calls `$('.price').text(newValue)`. That's it.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                        Your App                               │
├──────────────────────────────────────────────────────────────┤
│  Tier 1: data-scope="{ inline }"  (Alpine.js x-data model)  │
│  Tier 2: jqc.scope('name', fn)    (Alpine.data model)       │
│  Tier 3: define() / defineAsync() (Full component model)     │
│  defineTemplate()                 (React model, re-render)   │
├──────────────────────────────────────────────────────────────┤
│  signal()  computed()  effect()  batch()  watch()  nextTick()│
│  useEffect  useDebounce  useReducer  useLocalStorage (hooks)│
├──────────────────────────────────────────────────────────────┤
│  resource()                      (async data)                │
├──────────────────────────────────────────────────────────────┤
│  writable()  readable()  derived()  produce() (stores)       │
├──────────────────────────────────────────────────────────────┤
│  html``  css``  each()  clone()  refs()   (templates)        │
├──────────────────────────────────────────────────────────────┤
│  data-text  data-val  data-if  data-for   (directives)       │
│  data-show  data-transition  data-teleport                   │
│  data-on:click.prevent.debounce  (15+ modifiers)             │
├──────────────────────────────────────────────────────────────┤
│  jqc.template()  data-slot  auto-render (slots)              │
│  registry.boot()  registry.observe()                         │
├──────────────────────────────────────────────────────────────┤
│  logger  persist  undoable  validate     (middleware)         │
├──────────────────────────────────────────────────────────────┤
│                    jQuery + Real DOM                          │
└──────────────────────────────────────────────────────────────┘
```

---

## 3-Tier Component Model

### Tier 1: Inline Scope (Zero JS)

For simple interactive elements. No JS file needed:

```html
<div data-scope="{ count: 0 }">
  <span data-text="count"></span>
  <button data-on:click="count++">+1</button>
  <button data-on:click="count--">-1</button>
  <span data-show="count > 5" style="color:green">Over 5!</span>
</div>
```

Primitive values in the scope expression are auto-wrapped in signals. Full JavaScript expressions work in all directives.

### Tier 2: Named Scope (One Function)

For reusable components. Register a factory that returns a reactive scope:

```ts
import { jqc, signal } from 'jqc';

jqc.scope('dropdown', () => ({
  open: signal(false),
  toggle() { this.open.value = !this.open.value; },
  close() { this.open.value = false; },
}));
```

```html
<nav data-scope="dropdown">
  <button data-on:click="toggle()">
    Menu <span data-text="open ? '▲' : '▼'"></span>
  </button>
  <ul data-show="open" data-on:click.outside="close()" class="dropdown-menu">
    <li><a href="/profile">Profile</a></li>
    <li><a href="/settings">Settings</a></li>
  </ul>
</nav>
```

Initial data via `data-*` attributes:
```html
<div data-scope="dropdown" data-position="bottom">...</div>
```

### Tier 3: Full Component (define())

For library-grade components that need lifecycle hooks, middleware, scoped CSS, composables, typed events:

```ts
const DataTable = define({
  name: 'data-table',
  props: {
    url: { type: 'string', required: true },
    pageSize: { type: 'number', default: 20 },
  },
  setup(ctx) {
    const page = ctx.signal(0);
    const theme = ctx.use(useLocalStorage('theme', 'light'));

    ctx.cssVar('--bg', () => theme.value === 'dark' ? '#1a1a1a' : '#fff');

    ctx.effect(() => {
      console.log(`Fetching page ${page.value} from ${ctx.props.url.value}`);
    });
  },
});
```

### When to Use Each Tier

| Need | Tier |
|---|---|
| Counter, toggle, simple form | Tier 1 (inline) |
| Dropdown, tabs, accordion | Tier 2 (named scope) |
| Data table, form builder, editor | Tier 3 (full define()) |

---

## Expression Evaluation

All directives support full JavaScript expressions, not just key lookup:

```html
<span data-text="count > 0 ? 'Positive' : 'Non-positive'"></span>
<div data-show="items.length > 0 && !loading"></div>
<div data-class:highlight="count % 2 === 0"></div>
<button data-on:click="count = count * 2">Double</button>
```

Expressions are compiled once and cached. Signals are auto-unwrapped via a scope proxy, so `count` in an expression reads `count.value` transparently.

---

## 5 Ways to Render (pick what fits)

### 1. Directives — Zero JS templates

HTML is the entire component. JS only defines data and methods.

```html
<div id="counter">
  <button data-on:click="dec">−</button>
  <span data-text="display">0</span>
  <button data-on:click="inc">+</button>
  <input data-val="step" type="number" value="1" min="1" />
  <span data-show="isNegative" style="color:red">Gone negative!</span>
</div>
```

```ts
import { attach, signal, computed } from 'jqc';

attach('#counter', () => {
  const count = signal(0);
  const step = signal(1);

  return {
    count,
    step,
    display: computed(() => String(count.value)),
    isNegative: computed(() => count.value < 0),
    inc: () => count.update(n => n + step.peek()),
    dec: () => count.update(n => n - step.peek()),
  };
});
```

**Supported directives:**

| Directive | Effect |
|---|---|
| `data-text="expr"` | `$el.text(evaluate(expr))` |
| `data-html="expr"` | `$el.html(evaluate(expr))` |
| `data-show="expr"` | `$el.toggle(!!evaluate(expr))` |
| `data-hide="expr"` | inverse of show |
| `data-if="expr"` | conditionally add/remove `<template>` content |
| `data-for="item in items"` | loop over array, clone `<template>` per item |
| `data-val="key"` | two-way bind to `<input>` / `<select>` |
| `data-val.lazy.trim="key"` | with modifiers: `.lazy`, `.debounce.300`, `.number`, `.trim` |
| `data-class:name="expr"` | `$el.toggleClass('name', !!evaluate(expr))` |
| `data-attr:name="expr"` | `$el.attr('name', evaluate(expr))` |
| `data-prop:name="expr"` | `$el.prop('name', evaluate(expr))` |
| `data-css:prop="expr"` | `$el.css('prop', evaluate(expr))` |
| `data-on:event="method"` | `$el.on('event', scope.method)` or inline expression |
| `data-on:click.prevent="m"` | with `.preventDefault()` |
| `data-transition` | CSS transition for show/hide (default fade+scale) |
| `data-teleport="selector"` | move `<template>` content to target |
| `data-ref="name"` | collected into `scope.$refs.name` |
| `data-cloak` | removed after initialization (add CSS: `[data-cloak]{display:none}`) |
| `data-ignore` | skip directive processing for subtree |

**Conditional rendering:**
```html
<template data-if="items.length > 0">
  <h3>Items found!</h3>
</template>
```

**List rendering:**
```html
<template data-for="item in items" data-key="item.id">
  <li data-text="item.name"></li>
</template>
```

**Event modifiers** (15+): `.prevent`, `.stop`, `.self`, `.once`, `.outside`, `.window`, `.document`, `.debounce.300`, `.throttle.100`, `.enter`, `.escape`, `.space`, `.tab`, `.shift`, `.ctrl`, `.alt`, `.meta`, `.arrow-up`, `.arrow-down`

`data-val` is **two-way**: signal → DOM *and* DOM → signal. Works with `<input>`, `<textarea>`, `<select>`, checkboxes, range sliders. Modifiers: `.lazy`, `.debounce.300`, `.number`, `.trim`.

Custom directives via `registerDirective('tooltip', processor)`.

### 2. Attach mode — HTML in page, signals wire it up

```html
<div id="counter">
  <button data-ref="dec">−</button>
  <span data-ref="value">0</span>
  <button data-ref="inc">+</button>
</div>
```

```ts
import { define, css } from 'jqc';

const styles = css`
  & { display: flex; gap: 8px; }
  & [data-ref="value"] { font-size: 24px; font-weight: bold; }
  & [data-ref="value"].negative { color: red; }
`;

const Counter = define({
  name: 'counter',
  styles,
  // no render → attaches to existing DOM

  setup(ctx) {
    const count = ctx.signal(0);
    ctx.effect(() => ctx.$refs.value.text(count.value));
    ctx.effect(() => ctx.$refs.value.toggleClass('negative', count.value < 0));
    ctx.on('click', '[data-ref="dec"]', () => count.update(n => n - 1));
    ctx.on('click', '[data-ref="inc"]', () => count.update(n => n + 1));
  },
});

Counter.mount($('#counter'));
```

### 3. Template element — HTML in `<template>`, cloned on mount

```html
<template id="user-card-tpl">
  <div class="card">
    <img data-ref="avatar" />
    <h3 data-ref="name"></h3>
    <button data-ref="follow">Follow</button>
  </div>
</template>

<div id="user-card"></div>
```

```ts
const UserCard = define({
  name: 'user-card',
  render: '#user-card-tpl',  // CSS selector → <template> element

  setup(ctx) {
    const user = ctx.signal({ name: '', avatar: '' });
    const following = ctx.signal(false);

    ctx.effect(() => {
      ctx.$refs.name.text(user.value.name);
      ctx.$refs.avatar.attr('src', user.value.avatar);
    });
    ctx.effect(() => {
      ctx.$refs.follow.text(following.value ? 'Following ✓' : 'Follow');
    });
    ctx.on('click', '[data-ref="follow"]', () => following.update(v => !v));
  },
});
```

### 4. Render function — for dynamic / reusable components

```ts
import { define, html, css } from 'jqc';

const styles = css`
  & .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.5); }
  & .dialog { background: white; border-radius: 12px; padding: 24px; }
`;

const Modal = define({
  name: 'modal',
  styles,

  render: () => html`
    <div class="backdrop" data-ref="backdrop" style="display:none">
      <div class="dialog" data-ref="dialog" role="dialog">
        <button data-ref="close" aria-label="Close">×</button>
        <div data-ref="body"></div>
      </div>
    </div>
  `,

  setup(ctx) {
    const isOpen = ctx.signal(false);
    ctx.effect(() => {
      isOpen.value ? ctx.$refs.backdrop.show() : ctx.$refs.backdrop.hide();
    });
    ctx.listen('open', (html: string) => {
      ctx.$refs.body.html(html);
      isOpen.value = true;
    });
  },
});
```

`html` tagged template: arrays auto-join, `null`/`false` → empty string, Signals auto-unwrap, editor syntax highlighting with lit-html extension.

### 5. Auto-boot — register + discover

```html
<div data-jqc="counter">
  <button data-on:click="dec">−</button>
  <span data-text="count">0</span>
  <button data-on:click="inc">+</button>
</div>
```

```ts
import { register, boot, signal } from 'jqc';

register('counter', () => {
  const count = signal(0);
  return {
    count,
    inc: () => count.update(n => n + 1),
    dec: () => count.update(n => n - 1),
  };
});

$(boot); // finds all [data-jqc] on the page and attaches them
```

---

## Scoped Styles — `css` Tagged Template

```ts
import { css } from 'jqc';

const styles = css`
  & {
    display: flex;
    gap: 8px;
    font-family: 'JetBrains Mono', monospace;
  }
  & button {
    border-radius: ${radius}px;
    transition: all 0.15s ease;
  }
  & button:hover {
    transform: scale(1.05);
  }
`;

// Usage in define():
define({ styles, ... });

// Or manually:
$('#root').addClass(styles.scope);
styles.inject();  // idempotent — safe to call multiple times
styles.remove();  // cleanup
```

`&` is replaced with an auto-generated scope class. CSS stays in JS but with proper editor highlighting via tagged template extensions. No build step needed. Injected into `<head>` once per component type, auto-deduped.

---

## Reactive Lists — `each()`

No `innerHTML` nuke. No `.join('')`. Diffs by key, reuses DOM nodes, animates enter/leave.

```html
<template id="todo-tpl">
  <li class="todo-item">
    <input data-ref="check" type="checkbox" />
    <span data-ref="text"></span>
    <button data-ref="delete">×</button>
  </li>
</template>

<ul id="list"></ul>
```

```ts
import { each, refs } from 'jqc';

each({
  $container: $('#list'),
  items: todosSignal,           // reactive Signal<Todo[]>
  template: '#todo-tpl',        // <template> from the page
  key: (todo) => todo.id,       // stable identity for diffing
  enterClass: 'fade-in',        // CSS class during enter transition
  leaveClass: 'fade-out',       // CSS class during leave transition

  hydrate($el, todo) {
    const r = refs($el);        // data-ref lookup within cloned element
    r.text.text(todo.text);
    r.check.prop('checked', todo.done);

    r.check.on('change', () => toggleTodo(todo.id));
    r.delete.on('click', () => removeTodo(todo.id));

    return () => { r.check.off(); r.delete.off(); }; // cleanup
  },
});
```

Template can be a `<template>` selector OR a raw HTML string for when templates can't live in the page.

---

## Reactivity API

```ts
import { signal, computed, effect, batch, untracked, watch, nextTick } from 'jqc';

// Writable reactive value
const count = signal(0);
count.value;            // read (auto-tracks inside effects)
count.value = 5;        // write (notifies subscribers)
count.update(n => n+1); // functional update
count.peek();           // read WITHOUT tracking

// Derived value (lazy, cached)
const doubled = computed(() => count.value * 2);

// Side effect (auto-tracks, auto-reruns)
const stop = effect(() => {
  console.log(count.value);    // re-runs when count changes
  return () => cleanup();      // optional cleanup per run
});
stop();                        // dispose

// Batch multiple writes — effects flush once
batch(() => {
  x.value = 1;
  y.value = 2;
});  // effects run ONCE, not twice

// Read without subscribing
effect(() => {
  const a = count.value;                      // tracked
  const b = untracked(() => other.value);     // NOT tracked
});

// Watch — Vue-style explicit watcher with old/new values
const stopWatch = watch(count, (newVal, oldVal) => {
  console.log(`Changed from ${oldVal} to ${newVal}`);
});
watch([firstName, lastName], ([f, l], [prevF, prevL]) => { ... });
watch(count, cb, { immediate: true, once: true });

// nextTick — await DOM updates
count.value = 42;
await nextTick();
// DOM is now updated
```

---

## Async Data — `resource()`

```ts
import { resource, signal } from 'jqc';

// Simple fetch (runs once)
const config = resource(() => fetch('/api/config').then(r => r.json()));

// With reactive source — refetches when userId changes
const userId = signal(1);
const user = resource(userId, (id) =>
  fetch(`/api/users/${id}`).then(r => r.json())
);

effect(() => {
  if (user.loading.value) { showSpinner(); return; }
  if (user.error.value) { showError(user.error.value); return; }
  renderUser(user.data.value);
});

user.refetch();              // manual re-trigger
user.mutate({ name: 'New' }); // optimistic update
```

---

## Stores (external reactive state)

Live outside the component tree. Any component can subscribe.

```ts
import { writable, readable, derived } from 'jqc';

// Read + write
const auth = writable<User | null>(null);
auth.set(user);
auth.update(u => ({ ...u, name: 'New' }));
auth.reset();

// Read-only, producer-driven (lazy start/stop)
const clock = readable(new Date(), (set) => {
  const id = setInterval(() => set(new Date()), 1000);
  return () => clearInterval(id);  // stops when no subscribers
});

// Derived from other stores
const greeting = derived([auth], ([user]) =>
  user ? `Hello, ${user.name}` : 'Not logged in',
);

// Use in components — just read .value inside an effect
ctx.effect(() => {
  ctx.$refs.name.text(auth.value?.name ?? 'Guest');
  ctx.$refs.time.text(clock.value.toLocaleTimeString());
});
```

---

## Composable Behaviors

Reusable behavior as plain functions. No HTML strings. No CSS-in-JS. Just behavior.

```ts
// useKeyboardNav.ts — pure behavior, no markup
function useKeyboardNav(ctx, selector) {
  ctx.on('keydown', selector, function (e) {
    const items = ctx.$root.find(selector);
    const idx = items.index(this);
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
    if (next >= 0) { e.preventDefault(); items.eq(next).trigger('focus').trigger('click'); }
  });
}
```

```html
<!-- tabs.html — all markup lives here -->
<div data-scope="tabs" class="tabs">
  <div role="tablist">
    <button data-on:click="select(0)" data-class:active="active === 0"
            role="tab" data-attr:aria-selected="active === 0">Tab 1</button>
    <button data-on:click="select(1)" data-class:active="active === 1"
            role="tab" data-attr:aria-selected="active === 1">Tab 2</button>
  </div>
  <div data-show="active === 0" role="tabpanel">Panel 1</div>
  <div data-show="active === 1" role="tabpanel">Panel 2</div>
</div>
```

```css
/* tabs.css — all styles live here */
.tabs [role="tablist"] { display: flex; border-bottom: 1px solid #e0e0e0; }
.tabs [role="tab"] { padding: 12px 24px; border: none; background: none; cursor: pointer; }
.tabs [role="tab"].active { color: #1a73e8; border-bottom: 3px solid #1a73e8; }
.tabs [role="tabpanel"] { padding: 20px 4px; }
```

```ts
// tabs.ts — just data + behavior, no markup or styles
jqc.scope('tabs', () => {
  const active = signal(0);
  return {
    active,
    select(index: number) { active.value = index; },
  };
});
```

This replaces the old `defineHeadless()` → `.styled()` pattern which generated HTML and CSS strings in JS. The 3-tier model keeps each concern in its natural file.

---

## Hooks — React-Style Composables

JQC provides React/Preact-style hooks that work inside scope factories or any function.

### useEffect(fn, deps)

React-style effect with explicit dependency array. Only re-runs when deps change. Reads inside the callback do NOT auto-track.

```ts
import { useEffect, signal } from 'jqc';

const count = signal(0);
const other = signal('hello');

// Runs when count changes. Reading other.value does NOT trigger re-run.
useEffect(() => {
  document.title = `Count: ${count.value} (${other.value})`;
}, [count]);

// Run once on mount (empty deps). Return cleanup function.
useEffect(() => {
  const handler = () => console.log('scroll');
  window.addEventListener('scroll', handler);
  return () => window.removeEventListener('scroll', handler);
}, []);

// Watch multiple deps
useEffect(() => {
  fetchData(page.value, search.value);
}, [page, search]);
```

### All Hooks

| Hook | Returns | Description |
|---|---|---|
| `useEffect(fn, deps)` | `() => void` | React-style effect with dependency array |
| `useLocalStorage(key, initial)` | `Signal<T>` | Signal backed by localStorage |
| `useDebounce(signal, ms)` | `Signal<T>` | Debounced value (updates after silence) |
| `useThrottle(signal, ms)` | `Signal<T>` | Throttled value (updates at most once per ms) |
| `useReducer(reducer, initial)` | `[Signal<S>, dispatch]` | Redux-style state management |
| `useMediaQuery(query)` | `Signal<boolean>` | Reactive CSS media query match |
| `useWindowSize()` | `{ width, height }` | Reactive window dimensions |
| `useOnline()` | `Signal<boolean>` | Online/offline status |
| `useInterval(fn, ms)` | `Signal<number>` | Auto-cleanup interval with tick count |
| `useTimeout(ms)` | `{ ready, reset }` | One-shot delay |
| `useClickOutside($el, fn)` | `() => void` | Detect clicks outside element |
| `useHover($el)` | `Signal<boolean>` | Hover state |
| `useFocus($el)` | `Signal<boolean>` | Focus state |
| `useToggle(initial?)` | `[Signal<boolean>, toggle]` | Boolean toggle |
| `usePrevious(signal)` | `Signal<T \| undefined>` | Previous value tracker |
| `useCounter(initial?)` | `{ count, inc, dec, reset, set }` | Numeric counter |

### Using Hooks in Scopes

```ts
jqc.scope('app', ($el) => {
  // React-style hooks — just call them
  const theme = useLocalStorage('theme', 'dark');
  const isMobile = useMediaQuery('(max-width: 768px)');
  const { width } = useWindowSize();
  const online = useOnline();
  const [menuOpen, toggleMenu] = useToggle(false);
  const search = signal('');
  const debouncedSearch = useDebounce(search, 300);

  // useEffect with deps — only fetch when debounced search changes
  useEffect(() => {
    if (debouncedSearch.value) fetchResults(debouncedSearch.value);
  }, [debouncedSearch]);

  // useReducer for complex state
  const [state, dispatch] = useReducer((s, a) => {
    switch (a.type) {
      case 'add': return { ...s, items: [...s.items, a.item] };
      case 'remove': return { ...s, items: s.items.filter(i => i.id !== a.id) };
      default: return s;
    }
  }, { items: [] });

  return { theme, isMobile, width, online, menuOpen, toggleMenu, search, state, dispatch };
});
```

---

## Slots & Auto-Render

Scopes can register default templates. When a `data-scope` element is empty, the template auto-renders. Users override parts with `<template data-slot="name">`.

### Registering a Template

```ts
jqc.scope('card', () => ({ title: signal(''), body: signal('') }));

jqc.template('card', html`
  <div data-slot="header" class="card-header">
    <h3 data-text="title"></h3>
  </div>
  <div data-slot="body" class="card-body">
    <p data-text="body"></p>
  </div>
  <div data-slot="footer" class="card-footer">
    <button>OK</button>
  </div>
`);
```

### Zero-Config Usage

```html
<!-- Empty element — default template auto-renders -->
<div data-scope="card" data-title="Hello" data-body="World"></div>
```

### Slot Override

```html
<!-- Override just the footer slot -->
<div data-scope="card" data-title="Hello" data-body="World">
  <template data-slot="footer">
    <div class="card-footer">
      <button class="primary">Save</button>
      <button>Cancel</button>
    </div>
  </template>
</div>
```

The rest of the template renders from defaults — only the overridden slot is replaced.

---

## ComponentContext API Reference

### Signals & Binding

| Method | Description |
|---|---|
| `ctx.signal(value, name?)` | Scoped signal, auto-disposed on destroy |
| `ctx.computed(fn)` | Scoped computed, auto-disposed |
| `ctx.effect(fn)` | Scoped effect, auto-disposed. Return cleanup fn. |
| `ctx.bind(sel, method, getter)` | Shorthand: bind getter → jQuery method |

`ctx.bind()` supports: `text`, `html`, `val`, `attr`, `prop`, `css`, `class`, `toggle`, `show`

### Refs

| Method | Description |
|---|---|
| `ctx.ref('.selector')` | Cached `$root.find()` |
| `ctx.$refs.name` | Proxy for `data-ref="name"` attributes |

### Events

| Method | Description |
|---|---|
| `ctx.on(event, selector, handler)` | Delegated DOM event (survives re-renders) |
| `ctx.once(event, selector, handler)` | One-time delegated event |
| `ctx.emit(event, ...args)` | Custom component event |
| `ctx.listen(event, fn)` | Subscribe to component event |

### Lifecycle

`beforeMount` → `mounted` → `beforeUpdate` → `updated` → `beforeDestroy` → `destroyed`

Shortcuts: `ctx.onMount(fn)` (returns cleanup), `ctx.onDestroy(fn)`

### Context

| Method | Description |
|---|---|
| `ctx.provide(key, value)` | Provide to descendants (via real DOM tree) |
| `ctx.inject(key, fallback?)` | Inject from ancestor |
| `ctx.mountChild(key, def, sel, props)` | Mount child component |
| `ctx.destroyChild(key)` | Destroy specific child |

### Composables & Props (new)

| Method | Description |
|---|---|
| `ctx.use(composable)` | Use a composable function, auto-disposes on destroy |
| `ctx.props` | Reactive props (each is a Signal) |
| `ctx.cssVar(name, getter)` | Bind reactive value to CSS custom property |

### Utility

| Method | Description |
|---|---|
| `ctx.injectStyles(id, cssFn)` | Scoped CSS (injected once per type) |
| `ctx.transition(sel, name, dir)` | CSS transition helper (Vue-style classes) |
| `ctx.forceUpdate()` | Immediate template re-render |
| `ctx.onError(handler)` | Error boundary |

---

## CSS Philosophy

**Global CSS by default, scoped CSS opt-in.** Every no-build-step framework (Alpine, Stimulus, HTMX) uses global CSS. Scoped CSS only works well with a compiler.

| CSS Approach | JQC Support | When to Use |
|---|---|---|
| Global `.css` files | First-class (default) | Most apps — BEM, Tailwind, any CSS framework |
| JQC `css`` ` scoped | Opt-in for reusable libs | Component libraries, design systems |
| CSS custom properties | `ctx.cssVar()` + theming | Theme switching, design tokens |
| Tailwind utilities | Works alongside JQC | Teams already using Tailwind |

The `css`` ` tagged template now uses **adoptable stylesheets** (`CSSStyleSheet` API) when supported, with `<style>` tag fallback. One parsed sheet shared across all instances.

---

## Registry & Auto-Discovery

```ts
import { registry } from 'jqc';

// Register scopes (Tier 2)
registry.scope('dropdown', dropdownFactory);

// Register full components (Tier 3)
registry.component('ui/data-table', DataTable);

// Register a whole library
registry.componentAll('ui', { dataTable: DataTable, modal: ModalDef });

// Auto-mount everything on the page
registry.boot();

// Watch for dynamically added elements (MutationObserver)
registry.observe();

// Stop watching
registry.disconnect();
```

---

## Server-Rendered Pages

No separate hydration API. Server renders HTML with `data-*` attributes for initial state, client calls `boot()` — same as fresh mount.

```html
<!-- Server renders this (e.g. from Rails, Django, PHP) -->
<div data-scope="counter" data-count="42" data-step="5" data-cloak>
  <span data-text="count">42</span>
  <button data-on:click="count += step">+</button>
</div>
```

```ts
// Scope factory receives parsed data-* attrs as third argument
jqc.scope('counter', ($el, $refs, initial) => ({
  count: signal(initial.count ?? 0),
  step: signal(initial.step ?? 1),
}));

// Just boot. data-count="42" → { count: 42 } auto-coerced.
registry.boot();
```

Data attributes are auto-coerced: `"42"` → `42`, `"true"` → `true`, `"[1,2,3]"` → `[1,2,3]`. Kebab-case attributes become camelCase: `data-page-size="20"` → `{ pageSize: 20 }`. Works with any backend template engine: `data-count="<%= count %>"`, `data-count="{{ count }}"`, etc.

---

## Middleware

```ts
import { logger, persist, undoable, validate, debounceRender } from 'jqc';

defineTemplate({
  middleware: [
    logger('Editor'),                                    // log state changes + lifecycle
    validate(s => s.title.length <= 100 || 'Too long'),  // reject invalid patches
    persist('editor-state'),                              // auto-save to localStorage
    undoable(50),                                         // undo/redo via ctx.emit('undo')
    debounceRender(100),                                  // throttle re-renders
  ],
});
```

Custom middleware:
```ts
const analytics: Middleware = {
  name: 'analytics',
  priority: 90,
  onStateChange(prev, patch, ctx) {
    track('change', { component: ctx.uid, keys: Object.keys(patch) });
    return patch;
  },
};
```

---

## What's Borrowed From Where

| Pattern | Source | JQC |
|---|---|---|
| Signals + auto-tracking | Solid.js, Preact Signals | `signal()`, `computed()`, `effect()` |
| Declarative directives | Alpine.js, Knockout | `data-text`, `data-on:click`, `data-val` |
| Expression evaluation | Alpine.js, Vue | `evaluate()` with scope proxy |
| Inline scopes | Alpine.js `x-data` | `data-scope="{ count: 0 }"` |
| Named scopes | Alpine.data() | `jqc.scope('name', factory)` |
| Conditional/list render | Vue, Svelte | `data-if`, `data-for` |
| Watch with old/new | Vue 3 `watch()` | `watch()` with old/new values |
| Async data | Solid.js `createResource` | `resource()` |
| Composables | Vue 3 `use*` pattern | `ctx.use(composable)` |
| Reactive props | Vue 3 `defineProps` | `props: { name: PropDef }` |
| Reactive CSS vars | Vue 3 `v-bind()` in CSS | `ctx.cssVar()` |
| Transitions | Vue `<Transition>` | `data-transition`, `ctx.transition()` |
| Teleport | Vue `<Teleport>` | `data-teleport="selector"` |
| Attach to existing DOM | Stimulus, Alpine | `attach()`, `define()` without render |
| `<template>` cloning | Web Components, Lit | `clone()`, `render: '#tpl-id'` |
| Stores | Svelte | `writable()`, `readable()`, `derived()` |
| Provide / Inject | Vue 3 | `ctx.provide()`, `ctx.inject()` via DOM walk |
| Composable behaviors | Vue 3 composables | `ctx.use()` + plain functions |
| Lazy components | Vue `defineAsyncComponent` | `defineAsync()` |
| Middleware pipeline | Koa, Redux | `Middleware` with priority |
| Adoptable stylesheets | Lit | `css`` ` with `CSSStyleSheet` API |
| Reactive lists | Solid `<For>` | `each()` with keyed diffing |
| Auto-discovery | Stimulus, Turbo | `registry.boot()` + `registry.observe()` |
| Server initial state | Stimulus values | `data-*` attrs with auto-coercion |
| useEffect(fn, deps) | React/Preact hooks | `useEffect()` with dep array |
| Composable hooks | React/Vue hooks | `useLocalStorage`, `useDebounce`, `useReducer`, etc. |
| Slots + auto-render | Web Components slots | `jqc.template()` + `data-slot` |

---

## File Structure

```
src/
├── reactivity.ts   ← signal, computed, effect, batch, watch, nextTick
├── hooks.ts        ← useEffect, useLocalStorage, useDebounce, useReducer, etc.
├── async.ts        ← resource() async data primitive
├── stores.ts       ← writable, readable, derived, produce (deep clone)
├── template.ts     ← html``, css``, escapeHtml(), each(), clone(), refs()
├── directives.ts   ← expression engine (AST-sandboxed), scope proxy, all directives,
│                      scope/template registry, slots, auto-render, attach/boot
├── core.ts         ← ComponentContext (use/props/cssVar), define, defineTemplate,
│                      defineAsync, composables, middleware
└── index.ts        ← barrel export

components/         ← headless UI components with default templates
├── toast.ts        ← notification toasts
├── column-settings.ts
├── context-menu.ts
├── batch-panel.ts
├── inline-editor.ts
└── index.ts        ← import 'jqc/components' registers all
```

## License

MIT
