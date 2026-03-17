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
4. Call factory($el, $refs, initial) → scope
5. Process directives on all descendants
6. Remove data-cloak, set data-jqc-attached
```

## Nested Scopes

Scopes don't inherit from parent scopes. Each `data-scope` creates an independent reactive context:

```html
<div data-scope="app">
  <div data-scope="sidebar">
    <!-- sidebar has its own scope, can't read app's signals -->
  </div>
</div>
```

For shared state between scopes, use [stores](/guide/stores).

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
