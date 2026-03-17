# Templates API

## html\`...\`

Tagged template for HTML strings. Auto-joins arrays, nullifies falsy values, unwraps signals.

```ts
html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`
```

## css\`...\`

Scoped CSS. `&` becomes an auto-generated scope class.

```ts
const styles = css`& button { color: blue; }`;
styles.inject(); // → <head>
styles.remove(); // cleanup
styles.scope;    // class name
styles.cssText;  // raw CSS
```

## escapeHtml(str)

Escape HTML entities for safe interpolation.

```ts
html`<div>${escapeHtml(userInput)}</div>`
```

## each(options)

Reactive list rendering with keyed diffing.

```ts
each({
  $container: $('#list'),
  items: signal([...]),
  template: '#item-tpl',
  key: (item) => item.id,
  hydrate($el, item) { ... },
});
```

## clone(selector)

Clone a `<template>` element.

```ts
const $card = clone('#card-tpl');
```

## refs($root)

Build ref map from `data-ref` attributes.

```ts
const r = refs($('#component'));
r.title.text('Hello');
```
