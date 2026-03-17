# Composables

Composables are plain functions that encapsulate reusable reactive behavior. No special API — just functions that create signals and effects.

## Pattern

```ts
function useFeature($el, ...args) {
  const state = signal(initialValue);
  // setup effects, event listeners, etc.
  return { state, ...methods };
}
```

## Example: useClickOutside

```ts
import { signal, effect } from 'jqc';

function useClickOutside($el: JQuery, callback: () => void) {
  const handler = (e: Event) => {
    if (!$el[0]?.contains(e.target as Node)) callback();
  };
  document.addEventListener('mousedown', handler, true);
  effect(() => () => document.removeEventListener('mousedown', handler, true));
}
```

Usage in a scope:

```ts
jqc.scope('dropdown', ($el) => {
  const open = signal(false);
  useClickOutside($el, () => { open.value = false; });
  return { open, toggle() { open.value = !open.peek(); } };
});
```

## Example: useKeyboardNav

```ts
function useKeyboardNav($el: JQuery, selector: string) {
  $el.on('keydown', selector, function (e) {
    const items = $el.find(selector);
    const idx = items.index(this);
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
    if (next >= 0) {
      e.preventDefault();
      items.eq(next).trigger('focus');
    }
  });
}
```

## Example: useLocalStorage

JQC ships this as a built-in hook:

```ts
import { useLocalStorage } from 'jqc';

jqc.scope('app', () => {
  const theme = useLocalStorage('theme', 'light');
  // Reads from localStorage on init
  // Auto-saves to localStorage on every change
  return { theme };
});
```

## Composables vs Hooks

| | Composables | Hooks |
|---|---|---|
| What | Plain functions | Built-in JQC utilities |
| Import | Your code | `import { useEffect } from 'jqc'` |
| Examples | useClickOutside, useKeyboardNav | useEffect, useDebounce, useReducer |
| Pattern | Same — just functions that use signals | Same |

They're the same pattern. "Hooks" are composables that ship with JQC. "Composables" are the ones you write.

## With Tier 3 Components

In `define()` components, use `ctx.use()` for auto-cleanup:

```ts
const Modal = define({
  name: 'modal',
  setup(ctx) {
    const isOpen = ctx.signal(false);
    ctx.use((c) => useClickOutside(c.$root, () => { isOpen.value = false; }));
    return { isOpen };
  },
});
```
