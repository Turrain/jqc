# What is JQC?

JQC is a reactive component library built on top of jQuery. It adds **signals** (fine-grained reactivity) to jQuery without replacing it.

```
Signal changes → subscribed effect re-runs → jQuery patches exact node
```

No virtual DOM. No diffing. No reconciler. When a signal changes, the one effect that reads it re-runs and calls `$('.price').text(newValue)`. That's it.

## Why?

Most jQuery-to-React migrations fail because they're fighting the DOM. JQC goes the other direction: **keep the DOM, add reactivity.**

| What you get | How |
|---|---|
| Reactive state | `signal()`, `computed()`, `effect()` |
| Declarative DOM | `data-text`, `data-show`, `data-for` |
| Two-way binding | `data-val` on inputs |
| Components | `jqc.scope()` + `data-scope` |
| No build step | Works with a `<script>` tag |

## Philosophy

1. **HTML stays in HTML** — No JSX, no template strings, no `html\`\`\`` required
2. **CSS stays in CSS** — Global stylesheets by default, scoped CSS opt-in
3. **JS is just data + behavior** — Scope factories return signals and methods
4. **jQuery is an asset, not a liability** — Embraces `$()` for DOM manipulation

## Comparison

| Feature | JQC | Alpine.js | React | Vue |
|---|---|---|---|---|
| DOM model | Real DOM | Real DOM | Virtual DOM | Virtual DOM |
| Reactivity | Signals | Magics | useState | Refs |
| HTML ownership | `.html` files | `.html` files | JSX | SFC |
| Build step | Optional | None | Required | Required |
| jQuery | First-class | N/A | N/A | N/A |
| Bundle size | ~50KB gzip | ~15KB | ~45KB | ~33KB |

## Architecture

```
┌──────────────────────────────────────────────────────┐
│  Tier 1: data-scope="{ inline }"                     │
│  Tier 2: jqc.scope('name', fn)                       │
│  Tier 3: define() / defineAsync()                    │
├──────────────────────────────────────────────────────┤
│  signal()  computed()  effect()  watch()  nextTick() │
│  useEffect  useDebounce  useReducer  (hooks)         │
├──────────────────────────────────────────────────────┤
│  data-text  data-for  data-on:click  (directives)    │
├──────────────────────────────────────────────────────┤
│  jqc.template()  data-slot  (slots + auto-render)    │
├──────────────────────────────────────────────────────┤
│  registry.boot()  registry.observe()                 │
├──────────────────────────────────────────────────────┤
│                  jQuery + Real DOM                   │
└──────────────────────────────────────────────────────┘
```
