# Security

JQC's expression engine uses `new Function()` + `with()` which requires careful sandboxing. The framework implements a 3-layer defense.

## Layer 1: AST Validation

Every expression is parsed by [acorn](https://github.com/acornjs/acorn) into an AST before compilation. The validator rejects unsafe node types:

| Blocked | Why |
|---|---|
| `Function()`, `eval()` | Code execution |
| Arrow/function expressions | Function creation |
| `new` expressions | Constructor calls |
| `import()` | Dynamic module loading |
| `async`/`await`/generators | Async escape |
| String concatenation in computed keys | Bypasses property name checks |
| Dangerous global identifiers | `window`, `document`, `fetch`, etc. |

## Layer 2: Scope Proxy

The `with()` proxy traps ALL property lookups:

- **Allowed:** scope properties (auto-unwrapped signals), safe globals (Math, JSON, console)
- **Blocked:** `window`, `document`, `fetch`, `eval`, `Function`, `Proxy`, `Reflect`, `localStorage`, `setTimeout`, and 20+ more
- **`Object`/`Array`:** restricted to safe subset (`Object.keys`, `Array.isArray` — no `defineProperty`, `setPrototypeOf`)

The `has()` trap returns `true` for all string properties, forcing every variable through `get()`. The only exceptions are `$event` and `$el` (event handler parameters).

## Layer 3: Return Value Wrapping

Objects returned from scope signals are wrapped in defensive proxies:

- **Blocked properties:** `constructor`, `__proto__`, `prototype`, `__defineGetter__`, `valueOf`, `toString`
- **Arrays:** only safe methods allowed (`map`, `filter`, `slice`, etc.)
- **Recursive:** nested objects are also wrapped

## What's Protected

```html
<!-- All of these are blocked: -->
<span data-text="window.location"></span>           <!-- blocked global -->
<span data-text="''.constructor.constructor('...')()"></span>  <!-- AST blocks constructor -->
<span data-text="obj['con'+'structor']"></span>     <!-- AST blocks string concat in keys -->
<span data-text="(() => fetch('/steal'))()"></span>  <!-- AST blocks arrow functions -->
<span data-text="import('/evil.js')"></span>        <!-- AST blocks import() -->
```

## CSP Considerations

JQC uses `new Function()` which requires `unsafe-eval` in Content Security Policy. If your CSP blocks `eval`:

1. Use only Tier 2/3 components with method-name event handlers (no inline expressions)
2. Pre-compile expressions at build time (planned feature)

## XSS Prevention

- **`data-text`** — Safe. Uses jQuery `.text()` which escapes HTML entities.
- **`data-html`** — **Dangerous.** Renders raw HTML. Only use with trusted content.
- **`escapeHtml()`** — Utility function for manual escaping.

```ts
import { escapeHtml } from 'jqc';

// Safe:
html`<div>${escapeHtml(userInput)}</div>`
```

::: danger data-html
`data-html` renders unsanitized HTML. Never use with user-supplied content. Consider using a sanitizer like DOMPurify.
:::

## Reporting Vulnerabilities

If you find a sandbox escape, please report it responsibly. The expression sandbox is defense-in-depth — expressions should ideally only contain developer-authored code, not user input.
