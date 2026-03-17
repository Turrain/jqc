# 3-Tier Component Model

JQC provides three levels of abstraction. Start simple, add complexity only when needed.

## Tier 1: Inline Scope

**Zero JavaScript.** Everything in HTML.

```html
<div data-scope="{ count: 0, name: '' }">
  <input data-val="name" placeholder="Your name" />
  <p data-text="`Hello, ${name || 'stranger'}! Count: ${count}`"></p>
  <button data-on:click="count++">+1</button>
</div>
```

**Use for:** Counters, toggles, simple forms, progressive enhancement.

## Tier 2: Named Scope

**One function.** Register a factory that returns reactive state. Optional `ctx` argument unlocks lifecycle, provide/inject, `$dispatch`, and `$parent`.

```ts
jqc.scope('tabs', ($el, $refs, initial, ctx) => {
  const active = signal(initial?.active ?? 0);

  ctx.onMount(() => console.log('tabs mounted'));
  ctx.onDestroy(() => console.log('tabs destroyed'));

  return {
    active,
    select(index: number) { active.value = index; },
  };
});
```

```html
<div data-scope="tabs">
  <button data-on:click="select(0)" data-class:active="active === 0">Tab 1</button>
  <button data-on:click="select(1)" data-class:active="active === 1">Tab 2</button>
  <div data-show="active === 0">Panel 1</div>
  <div data-show="active === 1">Panel 2</div>
</div>
```

**Use for:** Dropdowns, tabs, accordions, any reusable UI pattern.

### With Initial Data

```html
<div data-scope="tabs" data-active="1" data-theme="dark">
```

```ts
jqc.scope('tabs', ($el, $refs, initial) => {
  const active = signal(initial?.active ?? 0);
  // initial.theme = "dark" (auto-coerced from data-theme)
});
```

### With JS Data

For large datasets, use `jqc.init()` instead of data attributes:

```ts
jqc.init('#my-table', { columns: [...], data: [...] });
boot();
```

### With Default Template

```ts
jqc.template('tabs', html`
  <div data-slot="tabs" role="tablist">
    <!-- Consumer fills this -->
  </div>
  <div data-slot="panels">
    <!-- Consumer fills this -->
  </div>
`);
```

```html
<!-- Auto-renders from template when empty -->
<div data-scope="tabs"></div>

<!-- Override a slot -->
<div data-scope="tabs">
  <template data-slot="tabs">
    <nav class="custom-tabs">...</nav>
  </template>
</div>
```

### ScopeContext (4th argument)

The optional `ctx` parameter gives Tier 2 scopes most of the power of Tier 3:

| Method | Description |
|---|---|
| `ctx.onMount(fn)` | Run after directives are processed. Return a cleanup function. |
| `ctx.onDestroy(fn)` | Run when the scope is destroyed. |
| `ctx.provide(key, value)` | Provide a value to descendant scopes. |
| `ctx.inject(key, fallback?)` | Inject a value from an ancestor scope. |
| `ctx.$dispatch(name, detail?)` | Dispatch a bubbling CustomEvent. |
| `ctx.$parent` | Access the nearest ancestor scope (live getter). |

Existing 3-arg factories (`($el, $refs, initial) => ...`) continue to work — the 4th arg is optional.

## Tier 3: Full Component

**Full power.** Middleware, scoped CSS, props validation, delegated events.

```ts
import { define, signal, css } from 'jqc';

const styles = css`
  & { display: flex; gap: 8px; }
  & .value { font-size: 24px; font-weight: bold; }
`;

const Counter = define({
  name: 'counter',
  styles,
  props: {
    initial: { type: 'number', default: 0 },
  },
  setup(ctx) {
    const count = ctx.signal(ctx.props.initial.value);
    ctx.effect(() => ctx.$refs.value.text(count.value));
    ctx.on('click', '.inc', () => count.update(n => n + 1));
    ctx.on('click', '.dec', () => count.update(n => n - 1));
    ctx.onMount(() => console.log('mounted'));
    ctx.onDestroy(() => console.log('destroyed'));
  },
});

Counter.mount($('#counter'));
```

**Use for:** Data tables, form builders, editors, design system components.

## When to Use Each Tier

| Need | Tier | Example |
|---|---|---|
| Toggle, counter, simple form | **Tier 1** (inline) | `data-scope="{ open: false }"` |
| Dropdown, tabs, accordion | **Tier 2** (named scope) | `jqc.scope('dropdown', fn)` |
| Data table, calendar, editor | **Tier 2 + template** | `jqc.scope()` + `jqc.template()` |
| Design system component | **Tier 3** (full define) | `define({ setup, styles, props })` |

::: tip Start Simple
Most components only need Tier 2. With `ScopeContext`, Tier 2 now supports lifecycle hooks, provide/inject, and `$dispatch`. Use Tier 3 only when you need middleware, scoped CSS, or props validation.
:::
