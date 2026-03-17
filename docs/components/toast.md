# Toast

Notification toasts with auto-dismiss.

## Quick Start

```ts
import 'jqc/components/toast';
import { boot } from 'jqc';
boot();
```

```html
<div data-scope="toast-container"></div>
```

## Showing Toasts

From within any scope, access the toast container's `show()` method:

```ts
// From JavaScript
const scope = document.querySelector('[data-scope="toast-container"]').__jqcScope;
scope.show('Saved successfully!', 'success');
scope.show('Something went wrong', 'error', 5000); // 5s duration
```

## Types

| Type | Visual |
|---|---|
| `'success'` | Green |
| `'info'` | Blue |
| `'warn'` | Yellow |
| `'error'` | Red |

## API

```ts
show(message: string, type?: 'success' | 'info' | 'warn' | 'error', duration?: number)
dismiss(id: number)
```

Default duration: 3000ms.
