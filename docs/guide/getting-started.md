# Getting Started

## Installation

::: code-group

```sh [npm]
npm install jqc
```

```sh [yarn]
yarn add jqc
```

```sh [pnpm]
pnpm add jqc
```

:::

> JQC requires jQuery >= 3.0 as a peer dependency.

## Quick Setup

### With a Bundler (Vite, Webpack)

```ts
import $ from 'jquery';
window.$ = $;
window.jQuery = $;

import { boot } from 'jqc';

$(() => boot());
```

### With Script Tags (No Build Step)

```html
<script src="https://cdn.jsdelivr.net/npm/jquery@4/dist/jquery.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/jqc/dist/jqc.umd.js"></script>
<script>
  $(function() { JQC.boot(); });
</script>
```

## Your First Reactive Element

Create an HTML file with a counter:

```html
<div data-scope="{ count: 0 }">
  <button data-on:click="count--">-</button>
  <span data-text="count">0</span>
  <button data-on:click="count++">+</button>
</div>
```

That's it. No JavaScript file needed. The `data-scope` expression creates reactive signals automatically. Click the buttons and the count updates.

::: tip How it works
- `data-scope="{ count: 0 }"` creates a scope with `count` as a `signal(0)`
- `data-text="count"` binds the `<span>` text to `count.value`
- `data-on:click="count++"` increments the signal on click
- When `count` changes, only the `<span>` updates — nothing else re-renders
:::

## Adding Behavior

For reusable components, register a named scope:

```ts
import { jqc, signal, computed } from 'jqc';

jqc.scope('counter', ($el, $refs, initial) => {
  const count = signal(initial?.count ?? 0);
  const step = signal(initial?.step ?? 1);

  return {
    count,
    step,
    display: computed(() => `Count: ${count.value}`),
    isNegative: computed(() => count.value < 0),
    inc() { count.update(n => n + step.peek()); },
    dec() { count.update(n => n - step.peek()); },
  };
});
```

```html
<div data-scope="counter" data-count="10" data-step="5">
  <button data-on:click="dec()">-</button>
  <span data-text="display">Count: 10</span>
  <button data-on:click="inc()">+</button>
  <input data-val="step" type="number" />
  <span data-show="isNegative" style="color:red">Gone negative!</span>
</div>
```

::: info Data attributes
- `data-count="10"` → passed as `initial.count = 10` (auto-coerced to number)
- `data-step="5"` → passed as `initial.step = 5`
- Kebab-case is camelCased: `data-page-size="20"` → `initial.pageSize = 20`
:::

## What's Next?

- [Reactivity](/guide/reactivity) — Understand signals, computed, and effects
- [Directives](/guide/directives) — All 17 directives with examples
- [3-Tier Model](/guide/component-tiers) — Choose the right abstraction level
