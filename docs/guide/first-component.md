# Your First Component

Let's build a dropdown menu step by step. We'll go from inline HTML to a reusable component.

## Step 1: Inline Scope (Tier 1)

The simplest approach — everything in HTML:

```html
<nav data-scope="{ open: false }">
  <button data-on:click="open = !open">
    Menu <span data-text="open ? '▲' : '▼'"></span>
  </button>
  <ul data-show="open">
    <li><a href="/profile">Profile</a></li>
    <li><a href="/settings">Settings</a></li>
    <li><a href="/logout">Logout</a></li>
  </ul>
</nav>
```

This works immediately. `open` is auto-wrapped in a `signal(false)`. Clicking the button toggles it. The `<ul>` shows/hides reactively.

## Step 2: Named Scope (Tier 2)

For reuse, extract the behavior into a scope factory:

```ts
// dropdown.ts
import { jqc, signal } from 'jqc';

jqc.scope('dropdown', () => {
  const open = signal(false);
  return {
    open,
    toggle() { open.value = !open.peek(); },
    close() { open.value = false; },
  };
});
```

```html
<nav data-scope="dropdown">
  <button data-on:click="toggle()">Menu</button>
  <ul data-show="open" data-on:click.outside="close()">
    <li><a href="/profile">Profile</a></li>
  </ul>
</nav>
```

Now you can use `data-scope="dropdown"` anywhere on the page. Each instance gets its own `open` signal.

## Step 3: Add a Default Template

If every dropdown looks the same, register a template so users don't have to write HTML:

```ts
import { html } from 'jqc';

jqc.template('dropdown', html`
  <button data-slot="trigger" data-on:click="toggle()">
    <span data-text="label"></span>
  </button>
  <ul data-slot="menu" data-show="open" data-on:click.outside="close()">
  </ul>
`);
```

```html
<!-- Zero HTML needed — auto-renders from template -->
<nav data-scope="dropdown" data-label="Menu"></nav>

<!-- Or override the menu slot -->
<nav data-scope="dropdown" data-label="Account">
  <template data-slot="menu">
    <div class="fancy-dropdown">
      <a href="/profile">Profile</a>
      <a href="/settings">Settings</a>
    </div>
  </template>
</nav>
```

## Step 4: Add Close-on-Escape

Composable behavior — just add it to the scope:

```ts
jqc.scope('dropdown', ($el) => {
  const open = signal(false);

  // Close on Escape key
  $(document).on('keydown.dropdown', (e) => {
    if (e.key === 'Escape' && open.peek()) open.value = false;
  });

  return {
    open,
    toggle() { open.value = !open.peek(); },
    close() { open.value = false; },
  };
});
```

Or use the `useClickOutside` hook:

```ts
import { useClickOutside } from 'jqc';

jqc.scope('dropdown', ($el) => {
  const open = signal(false);
  useClickOutside($el, () => { open.value = false; });
  return { open, toggle() { open.value = !open.peek(); } };
});
```

## The Pattern

1. Start with **inline HTML** (`data-scope="{ ... }"`)
2. Extract to **named scope** when you reuse it (`jqc.scope()`)
3. Add a **default template** when the HTML is always the same (`jqc.template()`)
4. Override specific parts with **slots** (`<template data-slot="...">`)

Each step is optional. Use only what you need.
