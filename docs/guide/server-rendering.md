# Server-Rendered Pages

No separate hydration API. Server renders HTML with `data-*` attributes. Client calls `boot()`.

## How It Works

```html
<!-- Server renders this (Rails, Django, PHP, any template engine) -->
<div data-scope="counter" data-count="42" data-step="5" data-cloak>
  <span data-text="count">42</span>
  <button data-on:click="count += step">+</button>
</div>
```

```ts
jqc.scope('counter', ($el, $refs, initial) => ({
  count: signal(initial.count ?? 0),
  step: signal(initial.step ?? 1),
}));

// Just boot — reads data-* attrs, attaches reactivity
boot();
```

The server pre-renders the visible content (`42`). The client attaches reactivity without re-rendering.

## Data Coercion

Attribute values are auto-coerced:

| Attribute | Parsed Value | Type |
|---|---|---|
| `data-count="42"` | `42` | number |
| `data-active="true"` | `true` | boolean |
| `data-items="[1,2,3]"` | `[1,2,3]` | array |
| `data-config='{"a":1}'` | `{a: 1}` | object |
| `data-name="hello"` | `"hello"` | string |
| `data-page-size="20"` | `pageSize: 20` | camelCase + number |

## With Template Engines

```erb
<!-- Rails ERB -->
<div data-scope="user-card" data-name="<%= @user.name %>" data-email="<%= @user.email %>">
```

```django
<!-- Django -->
<div data-scope="user-card" data-name="{{ user.name }}" data-email="{{ user.email }}">
```

```php
<!-- PHP -->
<div data-scope="user-card" data-name="<?= htmlspecialchars($user->name) ?>">
```

## data-cloak

Hide elements until JQC initializes:

```css
[data-cloak] { display: none !important; }
```

```html
<div data-scope="counter" data-cloak>
  <!-- Hidden until boot() processes it, then data-cloak is removed -->
</div>
```

## Large Data

For large datasets (tables, lists), use `jqc.init()` instead of data attributes:

```ts
// Server sends JSON via API or inline script
const data = await fetch('/api/users').then(r => r.json());

jqc.init('#user-table', { columns: [...], data });
boot();
```
