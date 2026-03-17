# Two-Way Binding

`data-val` creates a two-way binding between a signal and a form element.

## Basic Usage

```html
<input data-val="name" type="text" />
<textarea data-val="bio"></textarea>
<select data-val="country">
  <option value="us">United States</option>
  <option value="uk">United Kingdom</option>
</select>
```

The signal updates when the user types/selects, and the input updates when the signal changes programmatically.

## Input Types

`data-val` auto-handles different input types:

| Input Type | Signal Value |
|---|---|
| `text`, `email`, `url` | String |
| `number`, `range` | Number (auto-coerced) |
| `checkbox` | Boolean (`checked` property) |
| `textarea` | String |
| `select` | Selected `value` string |

```html
<input data-val="count" type="number" />   <!-- signal gets Number -->
<input data-val="agree" type="checkbox" />  <!-- signal gets Boolean -->
<input data-val="volume" type="range" />    <!-- signal gets Number -->
```

## Modifiers

| Modifier | Effect |
|---|---|
| `.lazy` | Update on `change` instead of `input` (fires on blur) |
| `.debounce.300` | Debounce updates by 300ms |
| `.number` | Always coerce to Number |
| `.trim` | Trim whitespace |

```html
<!-- Update only when user finishes typing (on blur) -->
<input data-val.lazy="email" type="email" />

<!-- Debounce — wait 300ms after last keystroke -->
<input data-val.debounce.300="search" type="text" />

<!-- Force number coercion -->
<input data-val.number="quantity" type="text" />

<!-- Trim whitespace -->
<input data-val.trim="username" type="text" />

<!-- Combine modifiers -->
<input data-val.lazy.trim="comment" type="text" />
```

::: tip Debounce vs Lazy
- `.lazy` — updates on `change` event (when input loses focus)
- `.debounce.300` — updates on `input` event, but waits 300ms after last keystroke
- Use `.debounce` for search fields, `.lazy` for form fields
:::

## Example: Search with Debounce

```html
<div data-scope="search-demo">
  <input data-val.debounce.300="query" placeholder="Search..." />
  <div data-text="`Searching for: ${query}`"></div>
  <div data-show="query.length > 0">
    <!-- results here -->
  </div>
</div>
```

```ts
jqc.scope('search-demo', () => ({
  query: signal(''),
}));
```
