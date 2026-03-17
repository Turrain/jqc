# Conditional Rendering & Lists

## data-if

Conditionally add or remove DOM elements. Must be on a `<template>` element:

```html
<template data-if="items.length > 0">
  <h3>Items found!</h3>
</template>

<template data-if="items.length === 0">
  <p>No items yet.</p>
</template>
```

When the condition is false, the content is removed from the DOM entirely. When true, it's cloned from the template and inserted.

::: warning data-if vs data-show
- `data-if` — **adds/removes DOM nodes**. Use for content that rarely toggles.
- `data-show` — **toggles display:none**. Use for content that toggles frequently (no DOM cost).
:::

## data-for

Repeat elements for each item in an array. Works on both `<template>` and regular elements.

### On `<template>` (Standard)

```html
<ul>
  <template data-for="item in items" data-key="item.id">
    <li data-text="item.name"></li>
  </template>
</ul>
```

### On Elements (No Template Wrapper)

When you need `data-for` inside `<tr>` or other table elements where `<template>` is invalid:

```html
<table>
  <thead>
    <tr>
      <th data-for="col in columns" data-key="col.key"
          data-text="col.label"
          data-on:click="setSort(col.key)"></th>
    </tr>
  </thead>
  <tbody>
    <tr data-for="row in rows" data-key="row.id">
      <td data-for="col in columns" data-key="col.key"
          data-text="row[col.key]"></td>
    </tr>
  </tbody>
</table>
```

The element itself is cloned for each item. `data-for` and `data-key` are stripped from clones. All other directives on the element (`data-text`, `data-class`, `data-on`) are processed with the loop variable in scope.

### Loop Variables

```html
<!-- Single variable -->
<template data-for="item in items">
  <span data-text="item.name"></span>
</template>

<!-- With index -->
<template data-for="(item, index) in items">
  <span data-text="index + ': ' + item.name"></span>
</template>
```

### Keys

`data-key` provides stable identity for efficient diffing:

```html
<template data-for="user in users" data-key="user.id">
  <div data-text="user.name"></div>
</template>
```

Without `data-key`, items are keyed by index (less efficient for reordering).

### Nested Loops

Element-level `data-for` supports nesting:

```html
<tr data-for="row in rows" data-key="row.id">
  <td data-for="col in columns" data-key="col.key"
      data-text="getValue(row, col.key)"></td>
</tr>
```

The inner loop has access to both `row` (outer) and `col` (inner) variables, plus all scope methods like `getValue`.

## Reactive Updates

Both `data-if` and `data-for` are fully reactive:

```ts
const items = signal([]);

// Adding items → data-for automatically adds DOM nodes
items.value = [...items.peek(), { id: 1, name: 'New' }];

// Removing items → DOM nodes removed
items.value = items.peek().filter(i => i.id !== 1);

// Replacing all → diffed by key, reuses matching nodes
items.value = newItemsArray;
```

The `data-for` directive diffs by key — existing items are reused (directives re-processed with new data), new items are cloned, removed items are disposed.
