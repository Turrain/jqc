# Scopes

Scopes are the core building block of JQC components. A scope is a reactive object that provides signals, computed values, and methods to the DOM.

## Registering a Scope

```ts
import { jqc, signal, computed } from 'jqc';

jqc.scope('user-card', ($el, $refs, initial) => {
  const name = signal(initial?.name ?? '');
  const email = signal(initial?.email ?? '');
  const initials = computed(() =>
    name.value.split(' ').map(n => n[0]).join('').toUpperCase()
  );

  return { name, email, initials };
});
```

### Factory Arguments

| Argument | Type | Description |
|---|---|---|
| `$el` | `JQuery` | The scope root element |
| `$refs` | `Record<string, JQuery>` | Elements with `data-ref` |
| `initial` | `Record<string, any>` | Parsed from `data-*` attributes or `jqc.init()` |
| `ctx` | `ScopeContext` | Optional. Lifecycle, provide/inject, `$dispatch`, `$parent` |

The 4th argument is optional — existing 3-arg factories continue to work.

## Initial Data

### From HTML Attributes

```html
<div data-scope="user-card" data-name="Alice" data-email="alice@example.com">
```

Auto-coercion: `"42"` → `42`, `"true"` → `true`, `"[1,2]"` → `[1,2]`, `data-page-size` → `pageSize`.

### From JavaScript

```ts
jqc.init('#card', { name: 'Alice', email: 'alice@example.com' });
boot();
```

Use `jqc.init()` for complex data (arrays, objects) to avoid JSON in HTML attributes.

## Scope Lifecycle

```
1. Auto-render template (if registered and element is empty)
2. Collect data-ref elements → $refs
3. Parse data-* attributes → initial
4. Create ScopeContext (Tier 2 only)
5. Call factory($el, $refs, initial, ctx) → scope
6. Process directives on all descendants
7. Remove data-cloak, set data-jqc-attached
8. Fire ctx.onMount() callbacks
```

### Lifecycle Hooks

Use the `ctx` argument to register lifecycle callbacks:

```ts
jqc.scope('chart', ($el, $refs, initial, ctx) => {
  let chart: Chart;

  ctx.onMount(() => {
    chart = new Chart($refs.canvas[0], { /* ... */ });
    // Return a cleanup function — runs on destroy
    return () => chart.destroy();
  });

  ctx.onDestroy(() => {
    console.log('chart scope destroyed');
  });

  return { /* ... */ };
});
```

`onMount` runs after all directives are processed, so the DOM is fully wired. If the returned value is a function, it runs as cleanup when the scope is destroyed.

### Auto-Cleanup

When using `registry.observe()`, scopes are automatically destroyed when their elements are removed from the DOM:

```ts
registry.observe(); // Enables auto-cleanup

// Later, removing the element destroys the scope automatically
$('#my-scope').remove(); // onDestroy callbacks fire
```

Nested scopes are destroyed deepest-first (children before parents).

## Nested Scopes

Each `data-scope` creates an independent reactive context, but you can communicate between them using `ctx`:

```html
<div data-scope="app">
  <div data-scope="sidebar">
    <!-- sidebar has its own scope -->
  </div>
</div>
```

### Provide / Inject

Share values from parent to descendant scopes via the DOM tree:

```ts
jqc.scope('theme-provider', ($el, $refs, initial, ctx) => {
  const theme = signal('light');
  ctx.provide('theme', theme);
  return { theme, toggle: () => theme.update(t => t === 'light' ? 'dark' : 'light') };
});

jqc.scope('themed-card', ($el, $refs, initial, ctx) => {
  const theme = ctx.inject('theme', signal('light'));
  return { theme };
});
```

```html
<div data-scope="theme-provider">
  <button data-on:click="toggle">Toggle Theme</button>
  <div data-scope="themed-card">
    <p data-text="`Current theme: ${theme}`"></p>
  </div>
</div>
```

`inject` walks up the DOM tree to find the nearest ancestor that called `provide` with the same key. If none is found, the fallback value is returned.

### $dispatch (Child → Parent Events)

Dispatch bubbling DOM events from a child scope to its parent:

```ts
jqc.scope('todo-item', ($el, $refs, initial, ctx) => {
  return {
    remove() { ctx.$dispatch('item-remove', { id: initial?.id }); },
  };
});

jqc.scope('todo-list', () => {
  const items = signal([{ id: 1, text: 'Buy milk' }, { id: 2, text: 'Walk dog' }]);
  return {
    items,
    handleRemove(e: JQuery.Event) {
      const id = (e as any).originalEvent.detail.id;
      items.update(list => list.filter(i => i.id !== id));
    },
  };
});
```

```html
<div data-scope="todo-list" data-on:item-remove="handleRemove($event)">
  <template data-for="item in items" data-key="item.id">
    <div data-scope="todo-item" data-attr:data-id="item.id">
      <span data-text="item.text"></span>
      <button data-on:click="remove">Remove</button>
    </div>
  </template>
</div>
```

`$dispatch` is also available directly in HTML expressions:

```html
<button data-on:click="$dispatch('save', { id: 42 })">Save</button>
```

### $parent

Access the nearest ancestor scope:

```ts
jqc.scope('child-widget', ($el, $refs, initial, ctx) => {
  const parent = ctx.$parent; // nearest ancestor scope or null
  // parent.someSignal.value — read parent state
  return {};
});
```

`$parent` is a live getter — it walks the DOM on each access so it's always current.

For shared state between unrelated scopes, use [stores](/guide/stores).

## Refs

Access child elements by name:

```html
<div data-scope="editor">
  <textarea data-ref="input"></textarea>
  <div data-ref="preview"></div>
</div>
```

```ts
jqc.scope('editor', ($el, $refs) => {
  // $refs.input → jQuery element for textarea
  // $refs.preview → jQuery element for div
  effect(() => {
    $refs.preview.html(marked($refs.input.val()));
  });
});
```

## Destroying Scopes

`boot()` returns an array of `AttachInstance` objects with `destroy()`:

```ts
const instances = boot();

// Later — tear down all scopes
instances.forEach(inst => inst.destroy());
```
