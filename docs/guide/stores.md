# Stores

Stores are Svelte-style external reactive containers that live **outside** the
component tree. Any component or effect can subscribe to a store. Under the hood,
stores wrap JQC signals, so reading `store.value` inside an `effect()` auto-tracks
just like a plain signal.

Three flavors:

| Factory | Access | Use case |
| --- | --- | --- |
| `writable(initial)` | read + write | Shared mutable state |
| `readable(initial, startFn)` | read only | Producer-driven values (timers, websockets) |
| `derived(stores, fn)` | read only | Computed from other stores |

```ts
import { writable, readable, derived } from 'jqc';
```

## writable

The most common store. Create it with an initial value. Read, write, update,
reset, and subscribe.

```ts
import { writable } from 'jqc';

const count = writable(0);

// Read (auto-tracks inside effects)
console.log(count.value); // 0

// Set a new value
count.set(5);

// Functional update
count.update(n => n + 1); // 6

// Reset to initial value
count.reset(); // 0
```

### Manual subscription

For non-reactive consumers (vanilla callbacks, third-party libraries), use
`subscribe()`. The callback fires immediately with the current value (Svelte
convention), then on every change.

```ts
const unsub = count.subscribe(value => {
  console.log('count is now', value);
});
// logs: "count is now 0" immediately

count.set(10);
// logs: "count is now 10"

unsub(); // stop listening
```

### WritableStore interface

```ts
interface WritableStore<T> {
  readonly value: T;       // auto-tracks inside effects
  peek(): T;               // read without tracking
  set(value: T): void;
  update(fn: (value: T) => T): void;
  reset(): void;           // revert to initial value
  subscribe(fn: (value: T) => void): () => void;
  readonly signal: Signal<T>;  // underlying signal for advanced composition
}
```

## readable

A read-only store driven by a producer function. The producer receives a `set`
callback and can optionally return a cleanup function. The store is **lazy** -- the
producer only starts when the first subscriber appears (or when `.value` is read).
It stops automatically when all subscribers leave.

```ts
import { readable } from 'jqc';

const time = readable(Date.now(), (set) => {
  const id = setInterval(() => set(Date.now()), 1000);
  return () => clearInterval(id); // cleanup on stop
});
```

This is perfect for values that come from external sources:

```ts
// Geolocation
const position = readable(null, (set) => {
  const id = navigator.geolocation.watchPosition(
    (pos) => set({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
  );
  return () => navigator.geolocation.clearWatch(id);
});

// WebSocket
const messages = readable([], (set) => {
  const ws = new WebSocket('wss://example.com/feed');
  const buffer = [];
  ws.onmessage = (e) => {
    buffer.push(JSON.parse(e.data));
    set([...buffer]);
  };
  return () => ws.close();
});
```

### Lazy start/stop lifecycle

```
                   first .subscribe() or .value read
                              │
                              ▼
                     ┌──────────────┐
                     │  start(set)  │
                     └──────────────┘
                              │
                              ▼
                     producer running ...
                              │
                   last subscriber leaves
                              │
                              ▼
                     ┌──────────────┐
                     │   cleanup()  │
                     └──────────────┘
```

### ReadableStore interface

```ts
interface ReadableStore<T> {
  readonly value: T;       // auto-tracks; triggers lazy start
  peek(): T;               // read without tracking (does NOT start producer)
  subscribe(fn: (value: T) => void): () => void;
  readonly signal: Signal<T>;
}
```

## derived

Compute a new store from one or more source stores. The derivation function
receives an array of the current source values.

```ts
import { writable, derived } from 'jqc';

const firstName = writable('Ada');
const lastName = writable('Lovelace');

const fullName = derived(
  [firstName, lastName],
  ([f, l]) => `${f} ${l}`,
);

console.log(fullName.value); // "Ada Lovelace"

firstName.set('Grace');
console.log(fullName.value); // "Grace Lovelace"
```

Derived stores are read-only and fully reactive. They recompute lazily using a
`computed()` signal under the hood.

### Deriving from a single store

Even with one source, pass it as an array:

```ts
const count = writable(0);
const doubled = derived([count], ([n]) => n * 2);
```

### Chaining derived stores

Derived stores are `ReadableStore` instances, so they can be sources for further
derivations:

```ts
const cart = writable([
  { name: 'Widget', price: 25, qty: 2 },
  { name: 'Gadget', price: 50, qty: 1 },
]);

const subtotal = derived([cart], ([items]) =>
  items.reduce((sum, i) => sum + i.price * i.qty, 0),
);

const tax = derived([subtotal], ([s]) => s * 0.08);

const total = derived([subtotal, tax], ([s, t]) => s + t);
// total.value === 108
```

### Signature

```ts
function derived<T, Sources extends ReadableStore<any>[]>(
  stores: [...Sources],
  fn: (values: { [K in keyof Sources]: /* inferred value type */ }) => T,
): ReadableStore<T>;
```

## produce

A deep-clone-and-mutate helper inspired by Immer. Use it with `store.update()` to
make immutable updates feel like mutable ones.

```ts
import { writable, produce } from 'jqc';

const todos = writable([
  { text: 'Buy milk', done: false },
  { text: 'Write docs', done: false },
]);

// Mark the first todo as done
todos.update(produce(draft => {
  draft[0].done = true;
}));

// Add a new todo
todos.update(produce(draft => {
  draft.push({ text: 'Ship it', done: false });
}));
```

`produce` deep-clones the current value, passes the clone to your recipe function,
then returns it. The original value is never mutated. This works correctly with
nested objects, arrays, `Date`, `RegExp`, `Map`, and `Set`.

### Signature

```ts
function produce<T extends Record<string, any> | any[]>(
  recipe: (draft: T) => void,
): (value: T) => T;
```

### Without produce

For comparison, the equivalent immutable update without `produce`:

```ts
// Without produce -- spread gymnastics
todos.update(items =>
  items.map((todo, i) =>
    i === 0 ? { ...todo, done: true } : todo
  )
);

// With produce -- just mutate the draft
todos.update(produce(draft => {
  draft[0].done = true;
}));
```

## Using Stores in Effects

Because stores wrap signals, they integrate seamlessly with `effect()` and
`useEffect()`.

```ts
import { writable, effect } from 'jqc';

const user = writable({ name: 'Guest', role: 'viewer' });

// Auto-tracks: re-runs whenever user changes
effect(() => {
  document.title = `${user.value.name} - Dashboard`;
});

user.set({ name: 'Alice', role: 'admin' });
// document.title is now "Alice - Dashboard"
```

### With useEffect

```ts
import { writable, useEffect } from 'jqc';

const theme = writable('light');

// Pass the underlying signal as a dependency
useEffect(() => {
  document.body.className = theme.value;
}, [theme.signal]);
```

## Using Stores in Components

Stores are ideal for shared state across multiple components.

```ts
// stores/auth.ts
import { writable, derived } from 'jqc';

export const user = writable(null);
export const isLoggedIn = derived([user], ([u]) => u !== null);
```

```ts
// components/header.ts
import { jqc, effect } from 'jqc';
import { user, isLoggedIn } from '../stores/auth';

jqc.scope('header', ($el) => {
  return {
    userName: user.signal,
    loggedIn: isLoggedIn.signal,
    logout() { user.set(null); },
  };
});
```

```ts
// components/login.ts
import { jqc, signal } from 'jqc';
import { user } from '../stores/auth';

jqc.scope('login-form', ($el) => {
  const email = signal('');
  const password = signal('');

  async function submit() {
    const result = await api.login(email.peek(), password.peek());
    user.set(result); // updates header automatically
  }

  return { email, password, submit };
});
```

Both components react to the same `user` store. When `login-form` calls
`user.set(result)`, the header component updates automatically.

## Stores vs Signals

| | Signal | Store |
| --- | --- | --- |
| Created with | `signal(value)` | `writable(value)` / `readable(...)` |
| Scope | Local to a component | Global, shared across components |
| Write API | `.value = x` / `.update(fn)` | `.set(x)` / `.update(fn)` / `.reset()` |
| Subscribe | Auto inside effects | Auto inside effects + manual `.subscribe()` |
| Use when | Local component state | Shared app state, external data sources |

Use signals for component-local state. Use stores when multiple components need to
read or write the same data.
