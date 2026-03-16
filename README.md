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
│  attach() + directives          (Alpine.js model)            │
│  define() without render        (Stimulus model)             │
│  define() with <template>       (Web Components model)       │
│  define() with render fn        (Solid.js model)             │
│  defineTemplate()               (React model, full re-render)│
│  defineHeadless() → .styled()   (Radix → shadcn/ui model)   │
├──────────────────────────────────────────────────────────────┤
│  signal()  computed()  effect()  batch()   (reactivity)      │
├──────────────────────────────────────────────────────────────┤
│  writable()  readable()  derived()         (stores)          │
├──────────────────────────────────────────────────────────────┤
│  html``  css``  each()  clone()  refs()    (templates)       │
├──────────────────────────────────────────────────────────────┤
│  data-text  data-val  data-on:click  ...   (directives)      │
├──────────────────────────────────────────────────────────────┤
│  logger  persist  undoable  validate       (middleware)       │
├──────────────────────────────────────────────────────────────┤
│                    jQuery + Real DOM                           │
└──────────────────────────────────────────────────────────────┘
```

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
| `data-text="key"` | `$el.text(scope.key)` |
| `data-html="key"` | `$el.html(scope.key)` |
| `data-show="key"` | `$el.toggle(!!scope.key)` |
| `data-hide="key"` | inverse of show |
| `data-val="key"` | two-way bind to `<input>` / `<select>` |
| `data-class:name="key"` | `$el.toggleClass('name', !!scope.key)` |
| `data-attr:name="key"` | `$el.attr('name', scope.key)` |
| `data-prop:name="key"` | `$el.prop('name', scope.key)` |
| `data-css:prop="key"` | `$el.css('prop', scope.key)` |
| `data-on:event="method"` | `$el.on('event', scope.method)` |
| `data-on:click.prevent="m"` | with `.preventDefault()` |
| `data-ref="name"` | collected into `scope.$refs.name` |

`data-val` is **two-way**: signal → DOM *and* DOM → signal. Works with `<input>`, `<textarea>`, `<select>`, checkboxes, range sliders.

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
import { signal, computed, effect, batch, untracked } from 'jqc';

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

## Headless → Styled

Separate behavior + a11y from visuals. Consumer provides rendering.

```ts
const HeadlessTabs = defineHeadless<TabsState, TabsSlots>({
  name: 'tabs',
  defaultState: () => ({ activeIndex: 0, tabs: [] }),
  setup(ctx) { /* keyboard nav, ARIA management */ },
  slots(state) { /* returns data + attrs per slot, no HTML */ },
  template: (rendered) => html`<div>${rendered.tabList}${rendered.panel}</div>`,
});

// Consumer: full visual control
HeadlessTabs.mount($('#tabs'), {
  tabList: ({ tabs }) => tabs.map(t =>
    html`<button ${t.attrs} class="${t.isActive ? 'active' : ''}">${t.label}</button>`
  ).join(''),
  panel: ({ content, attrs }) => html`<div ${attrs}>${content}</div>`,
}, { tabs: [...] });

// Or wrap it as a styled component — batteries included:
const MaterialTabs = HeadlessTabs.styled({
  defaultTheme: { activeColor: '#1a73e8' },
  css: (theme, scope) => `...`,
  slots: (theme) => ({ tabList: ..., panel: ... }),
});

MaterialTabs.mount($('#tabs'), { tabs: [...] });
```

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

### Utility

| Method | Description |
|---|---|
| `ctx.injectStyles(id, cssFn)` | Scoped CSS (injected once per type) |
| `ctx.transition(sel, name, dir)` | CSS transition helper (Vue-style classes) |
| `ctx.forceUpdate()` | Immediate template re-render |
| `ctx.onError(handler)` | Error boundary |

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
| Attach to existing DOM | Stimulus, Alpine | `attach()`, `define()` without render |
| `<template>` cloning | Web Components, Lit | `clone()`, `render: '#tpl-id'` |
| Stores | Svelte | `writable()`, `readable()`, `derived()` |
| Provide / Inject | Vue 3 | `ctx.provide()`, `ctx.inject()` via DOM walk |
| Headless → Styled | Radix → shadcn/ui | `defineHeadless()` → `.styled()` |
| Transition classes | Vue `<Transition>` | `ctx.transition()` |
| Middleware pipeline | Koa, Redux | `Middleware` with priority |
| Scoped CSS | CSS Modules, Lit | `css``\` tagged template |
| Reactive lists | Solid `<For>` | `each()` with keyed diffing |
| Auto-discovery | Stimulus, Turbo | `register()` + `boot()` |

---

## File Structure

```
src/
├── reactivity.ts   ← signal, computed, effect, batch, untracked    (273 lines)
├── stores.ts       ← writable, readable, derived, produce          (216 lines)
├── template.ts     ← html``, css``, each(), clone(), refs()        (391 lines)
├── directives.ts   ← attach(), register(), boot(), registerDirective() (445 lines)
├── core.ts         ← ComponentContext, define, defineTemplate,      (1049 lines)
│                      defineHeadless, middleware
├── examples.ts     ← Every pattern demonstrated                    (504 lines)
└── index.ts        ← barrel export                                 (79 lines)
                                                              Total: 2957 lines
```

## License

MIT
