# Component Communication

Scopes are isolated by default — one scope can't read another scope's signals. This is intentional. But components need to talk. Here are the patterns, from simplest to most powerful.

## 1. Shared Stores (Recommended)

The cleanest way. Create a store outside any scope. Any scope can read/write it.

```ts
// stores/cart.ts
import { writable, derived } from 'jqc';

export const cart = writable<Array<{ id: number; name: string; price: number }>>([]);
export const cartCount = derived([cart], ([items]) => items.length);
export const cartTotal = derived([cart], ([items]) => items.reduce((s, i) => s + i.price, 0));

export function addToCart(product) {
  cart.update(items => [...items, product]);
}

export function removeFromCart(id) {
  cart.update(items => items.filter(i => i.id !== id));
}
```

```ts
// scopes/product-list.ts
import { addToCart } from '../stores/cart';

jqc.scope('product-list', () => {
  const products = signal([...]);
  return {
    products,
    add(id) {
      const product = products.peek().find(p => p.id === id);
      if (product) addToCart(product);
    },
  };
});
```

```ts
// scopes/cart-widget.ts
import { cart, cartCount, cartTotal, removeFromCart } from '../stores/cart';

jqc.scope('cart-widget', () => ({
  items: cart,
  count: cartCount,
  total: cartTotal,
  remove: removeFromCart,
}));
```

```html
<!-- Two independent scopes, both reactive to the same store -->
<div data-scope="product-list">
  <template data-for="p in products" data-key="p.id">
    <div>
      <span data-text="p.name"></span>
      <button data-on:click="add(p.id)">Add to Cart</button>
    </div>
  </template>
</div>

<div data-scope="cart-widget">
  <span data-text="count + ' items'"></span>
  <span data-text="'$' + total.toFixed(2)"></span>
  <template data-for="item in items" data-key="item.id">
    <div>
      <span data-text="item.name"></span>
      <button data-on:click="remove(item.id)">×</button>
    </div>
  </template>
</div>
```

Click "Add to Cart" in the product list → cart widget updates instantly. No events, no callbacks, no glue code. The store IS the communication channel.

## 2. Signals as Shared State

For simpler cases, share a signal directly:

```ts
// Shared signal — created once, imported by multiple scopes
const selectedTab = signal(0);

jqc.scope('tab-nav', () => ({
  selected: selectedTab,
  select(i) { selectedTab.value = i; },
}));

jqc.scope('tab-content', () => ({
  selected: selectedTab,
}));
```

```html
<div data-scope="tab-nav">
  <button data-on:click="select(0)" data-class:active="selected === 0">Tab 1</button>
  <button data-on:click="select(1)" data-class:active="selected === 1">Tab 2</button>
</div>

<div data-scope="tab-content">
  <div data-show="selected === 0">Panel 1</div>
  <div data-show="selected === 1">Panel 2</div>
</div>
```

Two scopes, one signal. Both react to the same state.

## 3. DOM Events (Loose Coupling)

When scopes don't know about each other. Classic pub/sub via the DOM:

```ts
jqc.scope('search-bar', ($el) => {
  const query = signal('');

  // Emit a custom DOM event when search changes
  effect(() => {
    $el.trigger('search:change', [query.value]);
  });

  return { query };
});

jqc.scope('results-panel', ($el) => {
  const results = signal([]);

  // Listen for the custom event from anywhere in the DOM
  $(document).on('search:change', (e, query) => {
    results.value = filterResults(query);
  });

  return { results };
});
```

```html
<div data-scope="search-bar">
  <input data-val="query" placeholder="Search..." />
</div>

<!-- Could be anywhere on the page -->
<div data-scope="results-panel">
  <template data-for="r in results" data-key="r.id">
    <div data-text="r.title"></div>
  </template>
</div>
```

::: tip When to use DOM events
- Scopes are in different modules that shouldn't import each other
- Third-party code needs to react to your component
- You want WordPress/CMS-style extensibility
:::

## 4. Provide / Inject (Tier 3 Only)

For `define()` components with parent-child relationships via the DOM tree:

```ts
const Parent = define({
  name: 'parent',
  setup(ctx) {
    const theme = ctx.signal('light');
    ctx.provide('theme', theme);
    return { theme };
  },
});

const Child = define({
  name: 'child',
  setup(ctx) {
    const theme = ctx.inject('theme', signal('light'));
    ctx.effect(() => {
      ctx.$root.css('background', theme.value === 'dark' ? '#1a1a1a' : '#fff');
    });
  },
});
```

```html
<div id="app">
  <div id="sidebar"></div>
</div>
```

```ts
const parent = Parent.mount($('#app'));
const child = Child.mount($('#sidebar'));
// child reads theme from parent via DOM tree walk
```

## 5. jqc.init() for Parent → Child Data

Pass data from a parent scope to a child element before boot:

```ts
jqc.scope('dashboard', ($el) => {
  const userId = signal(42);

  // Pass data to child scope elements
  effect(() => {
    const profileEl = $el.find('[data-scope="profile"]')[0];
    if (profileEl) jqc.init(profileEl, { userId: userId.value });
  });

  return { userId };
});
```

## Choosing a Pattern

| Pattern | Coupling | Direction | Best for |
|---|---|---|---|
| **Shared store** | Low | Any ↔ Any | Global state (auth, cart, theme) |
| **Shared signal** | Medium | Any ↔ Any | Simple shared value between 2-3 scopes |
| **DOM events** | None | Up / broadcast | Loose coupling, plugins, CMS |
| **Provide/Inject** | Parent→Child | Down | Tier 3 component trees |
| **jqc.init()** | Parent→Child | Down | Passing data before mount |

::: tip Start with stores
90% of component communication is solved by shared stores. They're simple, reactive, and don't couple your scopes. Use DOM events only when you genuinely need loose coupling.
:::

## Anti-Patterns

### Don't query the DOM to read another scope's state

```ts
// BAD — fragile, not reactive
const otherScope = document.querySelector('[data-scope="other"]').__jqcScope;
const value = otherScope.count.value;
```

### Don't use global variables

```ts
// BAD — no reactivity, no cleanup
window.sharedState = { count: 0 };
```

### Don't over-engineer

```ts
// BAD — event bus, mediator pattern, message queue for two components
// that just need to share a boolean

// GOOD
const menuOpen = signal(false); // done
```
