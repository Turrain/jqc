# Reactivity API

## signal(value, equals?)

Create a reactive signal.

```ts
const count = signal(0);
count.value;            // read (auto-tracks in effects)
count.value = 5;        // write (notifies subscribers)
count.update(n => n+1); // functional update
count.peek();           // read WITHOUT tracking
count.subscriberCount;  // number of active subscribers
```

**Parameters:**
- `value: T` — initial value
- `equals?: (a: T, b: T) => boolean` — custom equality check (default: `Object.is`)

**Returns:** `Signal<T>`

## computed(fn, equals?)

Create a derived reactive value. Lazy — only recomputes when deps change and value is read.

```ts
const doubled = computed(() => count.value * 2);
doubled.value;  // reads count, caches result
doubled.peek(); // reads without tracking
doubled.dispose(); // cleanup
```

## effect(fn)

Create a reactive side effect. Runs immediately, re-runs when deps change.

```ts
const stop = effect(() => {
  console.log(count.value);  // re-runs when count changes
  return () => cleanup();    // optional cleanup
});
stop(); // dispose
```

**Returns:** `() => void` — dispose function

## batch(fn)

Group multiple signal writes. Effects flush once after batch completes.

```ts
batch(() => {
  x.value = 1;
  y.value = 2;
}); // effects run ONCE
```

## untracked(fn)

Read signals without subscribing.

```ts
effect(() => {
  const a = count.value;                    // tracked
  const b = untracked(() => other.value);   // NOT tracked
});
```

## watch(source, callback, options?)

Watch signals with old/new values.

```ts
watch(count, (newVal, oldVal) => { ... });
watch([a, b], ([newA, newB], [oldA, oldB]) => { ... });
watch(count, cb, { immediate: true, once: true });
```

**Returns:** `() => void` — stop function

## nextTick()

Returns a promise that resolves after microtask queue drains.

```ts
count.value = 42;
await nextTick();
// DOM is now updated
```
