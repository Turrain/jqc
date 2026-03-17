# Reactivity

JQC's reactivity system is built on **signals** -- fine-grained reactive primitives inspired by Solid.js. Unlike virtual-DOM frameworks that re-render component trees, JQC tracks exactly which pieces of DOM depend on which data and updates only those pieces.

## signal(value)

A signal holds a single reactive value. Reading `.value` inside an `effect` or `computed` automatically subscribes to changes. Writing `.value` triggers all subscribers.

```ts
import { signal } from 'jqc';

const count = signal(0);

// Read
console.log(count.value); // 0

// Write
count.value = 5;
console.log(count.value); // 5
```

### update(fn)

Derive the next value from the current one -- useful for increments, toggles, and array mutations:

```ts
const count = signal(0);

count.update(n => n + 1); // 1
count.update(n => n * 10); // 10
```

### peek()

Read the current value **without subscribing**. Inside an effect, `peek()` will not create a dependency:

```ts
const count = signal(0);

effect(() => {
  // This effect will NOT re-run when count changes
  console.log('Peeked:', count.peek());
});
```

::: tip When to use peek()
Use `peek()` when you need to read a signal's value inside an effect but don't want that effect to re-run when the signal changes. A common example is reading a "step" value when handling a button click:

```ts
const count = signal(0);
const step = signal(1);

// step.peek() reads the step without subscribing to it
const inc = () => count.update(n => n + step.peek());
```
:::

### Custom equality

By default, signals use `Object.is` to compare old and new values. Pass a custom comparator to control when subscribers are notified:

```ts
const coords = signal(
  { x: 0, y: 0 },
  (a, b) => a.x === b.x && a.y === b.y
);

// This will NOT notify subscribers (values are "equal")
coords.value = { x: 0, y: 0 };
```

## computed(fn)

A computed signal derives its value from other signals. It is **lazy** -- the function only runs when `.value` is read -- and **cached** -- subsequent reads return the cached value until a dependency changes.

```ts
import { signal, computed } from 'jqc';

const firstName = signal('John');
const lastName = signal('Doe');

const fullName = computed(() => `${firstName.value} ${lastName.value}`);

console.log(fullName.value); // "John Doe"

firstName.value = 'Jane';
console.log(fullName.value); // "Jane Doe"
```

### Lazy evaluation

The computed function does **not** run eagerly. It only executes when you access `.value`:

```ts
const expensive = computed(() => {
  console.log('Computing...');
  return heavyCalculation(data.value);
});

// Nothing logged yet -- the function hasn't run

console.log(expensive.value);
// "Computing..." logged, then result returned
```

### Caching

If no dependencies have changed, reading `.value` again returns the cached result without re-running the function:

```ts
const count = signal(5);
const doubled = computed(() => {
  console.log('Recomputing');
  return count.value * 2;
});

doubled.value; // logs "Recomputing", returns 10
doubled.value; // no log -- returns cached 10

count.value = 6;
doubled.value; // logs "Recomputing", returns 12
```

::: warning Computed signals are read-only
Attempting to write to a computed signal throws an error:

```ts
const doubled = computed(() => count.value * 2);
doubled.value = 10; // Error: Cannot set a computed signal directly
```
:::

### Disposing a computed

Computed signals internally track their dependencies. Call `.dispose()` to release them when no longer needed:

```ts
const doubled = computed(() => count.value * 2);

// Later, when you're done:
doubled.dispose();
```

## effect(fn)

An effect runs a function immediately and re-runs it whenever any signal read inside that function changes. It returns a **dispose** function to stop the effect.

```ts
import { signal, effect } from 'jqc';

const name = signal('World');

const dispose = effect(() => {
  console.log(`Hello, ${name.value}!`);
});
// Logs: "Hello, World!"

name.value = 'JQC';
// Logs: "Hello, JQC!"

dispose(); // Stop watching

name.value = 'Nobody';
// Nothing logged -- effect is disposed
```

### Auto-tracking

You do not need to list dependencies. JQC automatically tracks which signals are read during each execution. If your effect reads different signals on different runs, the dependency set updates automatically:

```ts
const showDetails = signal(false);
const summary = signal('Short text');
const details = signal('Long detailed text');

effect(() => {
  if (showDetails.value) {
    console.log(details.value); // subscribes to both showDetails + details
  } else {
    console.log(summary.value); // subscribes to both showDetails + summary
  }
});
```

### Cleanup functions

Return a function from the effect callback to run cleanup before each re-execution and on dispose:

```ts
const query = signal('');

const dispose = effect(() => {
  const controller = new AbortController();

  fetch(`/api/search?q=${query.value}`, { signal: controller.signal })
    .then(r => r.json())
    .then(data => renderResults(data));

  // Returned function runs before the next execution,
  // aborting the in-flight request
  return () => controller.abort();
});

// When the effect is disposed, cleanup also runs
dispose();
```

::: tip Effects in components
When using `attach()` or `jqc.scope()`, effects are automatically disposed when the component is destroyed. You rarely need to call `dispose()` manually in component code.
:::

## batch(fn)

By default, every signal write triggers its subscribers immediately. `batch()` groups multiple writes so subscribers run only **once**, after all writes complete:

```ts
import { signal, effect, batch } from 'jqc';

const first = signal('John');
const last = signal('Doe');

effect(() => {
  console.log(`${first.value} ${last.value}`);
});
// Logs: "John Doe"

// Without batch: effect runs twice (once per write)
first.value = 'Jane';
// Logs: "Jane Doe"
last.value = 'Smith';
// Logs: "Jane Smith"

// With batch: effect runs once after both writes
batch(() => {
  first.value = 'Bob';
  last.value = 'Jones';
});
// Logs: "Bob Jones" (only once)
```

::: tip When to batch
Batch whenever you update multiple signals that feed into the same effect or computed. This avoids intermediate states and wasted DOM updates. Event handlers inside `data-on:` expressions are a common place to batch:

```ts
function resetForm() {
  batch(() => {
    name.value = '';
    email.value = '';
    errors.value = [];
  });
}
```
:::

## untracked(fn)

Run a function **without** subscribing to any signals read inside it. The function's return value is passed through:

```ts
import { signal, effect, untracked } from 'jqc';

const count = signal(0);
const label = signal('Count');

effect(() => {
  // Subscribes to label.value but NOT count.value
  const currentLabel = label.value;
  const currentCount = untracked(() => count.value);
  console.log(`${currentLabel}: ${currentCount}`);
});
```

::: warning Difference from peek()
`peek()` is a method on a single signal. `untracked()` wraps an entire block of code, suppressing tracking for every signal read inside it -- useful when you need to read multiple signals without subscribing.
:::

## watch(source, callback, options)

Watch one or more reactive sources and invoke a callback with the old and new values whenever they change. Returns a stop function.

### Watching a single signal

```ts
import { signal, watch } from 'jqc';

const count = signal(0);

const stop = watch(count, (newVal, oldVal) => {
  console.log(`Changed from ${oldVal} to ${newVal}`);
});

count.value = 1;
// Logs: "Changed from 0 to 1"

count.value = 2;
// Logs: "Changed from 1 to 2"

stop(); // Stop watching
```

### Watching a getter function

Pass a function instead of a signal to watch a derived expression:

```ts
const count = signal(0);

watch(
  () => count.value * 2,
  (newVal, oldVal) => {
    console.log(`Doubled changed: ${oldVal} -> ${newVal}`);
  }
);
```

### Watching multiple sources

Pass an array of signals or getter functions. The callback receives arrays of values:

```ts
const firstName = signal('John');
const lastName = signal('Doe');

watch(
  [firstName, lastName],
  ([newFirst, newLast], [oldFirst, oldLast]) => {
    console.log(`Name changed from ${oldFirst} ${oldLast} to ${newFirst} ${newLast}`);
  }
);
```

### Options

#### `immediate`

Run the callback immediately with the current value:

```ts
const count = signal(5);

watch(count, (newVal, oldVal) => {
  console.log(`Value: ${newVal}, was: ${oldVal}`);
}, { immediate: true });
// Logs immediately: "Value: 5, was: 5"
```

#### `once`

Automatically stop after the first change:

```ts
const ready = signal(false);

watch(ready, (val) => {
  if (val) initializeApp();
}, { once: true });

ready.value = true;
// Callback fires once, then the watcher is automatically stopped
```

::: tip watch vs effect
Use **`effect`** when you want to perform side effects that depend on signals (DOM updates, logging, network requests). Use **`watch`** when you specifically need old/new value comparison or want a callback that does not run on the initial value (unless `immediate` is set).
:::

## nextTick()

Returns a promise that resolves after the current microtask queue is flushed. Use it to wait for the DOM to update after a reactive change:

```ts
import { signal, nextTick } from 'jqc';

const message = signal('Hello');

// In a data-scope context, changing a signal queues DOM updates
message.value = 'Updated';

await nextTick();
// DOM is now updated -- safe to measure, read layout, etc.
const height = document.querySelector('.message')?.clientHeight;
```

::: tip Common use case
`nextTick()` is especially useful in tests and when you need to read DOM measurements after a reactive update:

```ts
count.value = 42;
await nextTick();
expect($('[data-text="count"]').text()).toBe('42');
```
:::

## Summary

| Function | Purpose | Returns |
|---|---|---|
| `signal(value)` | Create a mutable reactive value | `Signal<T>` |
| `computed(fn)` | Derive a cached, lazy reactive value | `Computed<T>` |
| `effect(fn)` | Run side effects on signal changes | `() => void` (dispose) |
| `batch(fn)` | Group writes, notify once | `void` |
| `untracked(fn)` | Read without subscribing | `T` (return value of fn) |
| `watch(source, cb)` | Observe changes with old/new values | `() => void` (stop) |
| `nextTick()` | Await DOM updates | `Promise<void>` |
