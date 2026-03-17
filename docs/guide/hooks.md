# Hooks

JQC ships a library of React/Preact-style composable hooks. They are plain functions
that create and return reactive signals -- call them inside `jqc.scope()` factories or
anywhere you work with signals. No rules of hooks, no special ordering constraints.

```ts
import {
  useEffect, useLocalStorage, useDebounce,
  useWindowSize, useOnline,
} from 'jqc';

jqc.scope('app', ($el) => {
  const theme = useLocalStorage('theme', 'dark');
  const query = useDebounce(search, 300);
  const { width } = useWindowSize();
  const online = useOnline();

  return { theme, query, width, online };
});
```

## useEffect

React-style effect with an explicit dependency array. The callback only re-runs when
a signal in `deps` changes. Any signal reads **inside** the callback body are
**untracked** -- only the deps array determines when the effect fires.

```ts
import { signal, useEffect } from 'jqc';

const count = signal(0);
const other = signal('hello');

// Re-runs when `count` changes.
// Reading `other` inside the body does NOT cause re-runs.
useEffect(() => {
  document.title = `Count: ${count.value} (${other.value})`;
}, [count]);
```

### Empty deps -- run once

Pass an empty array to run the callback exactly once, on creation.
Return a cleanup function and it will run when the scope is disposed.

```ts
useEffect(() => {
  console.log('mounted');
  const controller = new AbortController();
  fetchInitialData(controller.signal);

  return () => {
    console.log('destroyed');
    controller.abort();
  };
}, []);
```

### Multiple deps

```ts
const page = signal(1);
const search = signal('');

useEffect(() => {
  fetchData(page.value, search.value);
}, [page, search]);
```

### Cleanup

Return a function from the callback. It runs before every re-execution and when
the effect is disposed.

```ts
useEffect(() => {
  const id = setInterval(() => tick(), 1000);
  return () => clearInterval(id);
}, []);
```

### Signature

```ts
function useEffect(
  callback: () => void | (() => void),
  deps: Array<Signal<any> | (() => any)>,
): () => void;   // returns a dispose function
```

`deps` accepts raw `Signal` references or getter functions. When every entry is a
`Signal`, JQC automatically uses the faster `fixedEffect` path internally.

## fixedEffect

The low-level primitive behind `useEffect`. It subscribes to the given signals
**once** and never re-tracks, which means it skips the epoch/cursor/cleanup
machinery on every run. Use it when you need maximum throughput on a hot path.

```ts
import { signal, fixedEffect } from 'jqc';

const count = signal(0);
const page = signal(1);
const search = signal(''); // read but NOT a dependency

const stop = fixedEffect([count, page], () => {
  // Runs when count OR page change.
  // search.value is read here but does NOT trigger re-runs.
  fetchData(count.value, page.value, search.value);
});

// Later: stop listening
stop();
```

### Signature

```ts
function fixedEffect(
  deps: Signal<any>[],
  callback: () => void | (() => void),
): () => void;   // returns a dispose function
```

::: tip Performance
`fixedEffect` is ~1.3x faster than a regular `effect()` for same-dependency
updates, and up to ~10x faster when the callback reads signals it should not react
to. `useEffect` delegates to `fixedEffect` automatically when all deps are signals.
:::

## useLocalStorage

Signal backed by `localStorage`. Reads the stored value on initialization and
writes back on every change.

```ts
import { useLocalStorage } from 'jqc';

const theme = useLocalStorage('theme', 'light');
theme.value = 'dark'; // saved to localStorage immediately
```

Refresh the page and `theme.value` will be `'dark'`.

### Signature

```ts
function useLocalStorage<T>(key: string, initial: T): Signal<T>;
```

## useDebounce

Returns a signal that updates only after the source stops changing for `ms`
milliseconds.

```ts
import { signal, useDebounce } from 'jqc';

const search = signal('');
const debouncedSearch = useDebounce(search, 300);

// Type rapidly into search -- debouncedSearch updates 300ms after you stop
```

### Signature

```ts
function useDebounce<T>(source: Signal<T>, ms: number): Signal<T>;
```

## useThrottle

Returns a signal that updates at most once per `ms` milliseconds.

```ts
import { signal, useThrottle } from 'jqc';

const scrollY = signal(0);
const throttledY = useThrottle(scrollY, 100);
```

### Signature

```ts
function useThrottle<T>(source: Signal<T>, ms: number): Signal<T>;
```

## useReducer

Redux-style state management. Returns a signal and a `dispatch` function.

```ts
import { useReducer } from 'jqc';

const [state, dispatch] = useReducer((state, action) => {
  switch (action.type) {
    case 'increment': return { count: state.count + 1 };
    case 'decrement': return { count: state.count - 1 };
    case 'reset':     return { count: 0 };
    default:          return state;
  }
}, { count: 0 });

dispatch({ type: 'increment' });
// state.value => { count: 1 }
```

### Signature

```ts
function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initial: S,
): [Signal<S>, (action: A) => void];
```

## useMediaQuery

Reactive CSS media query. The returned signal updates live when the match state
changes.

```ts
import { useMediaQuery } from 'jqc';

const isMobile = useMediaQuery('(max-width: 768px)');
const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');

useEffect(() => {
  $el.toggleClass('dark', prefersDark.value);
}, [prefersDark]);
```

### Signature

```ts
function useMediaQuery(query: string): Signal<boolean>;
```

## useWindowSize

Reactive `window.innerWidth` and `window.innerHeight`.

```ts
import { useWindowSize } from 'jqc';

const { width, height } = useWindowSize();
// width.value and height.value update on resize
```

### Signature

```ts
function useWindowSize(): {
  width: Signal<number>;
  height: Signal<number>;
};
```

## useOnline

Tracks the browser's online/offline status.

```ts
import { useOnline } from 'jqc';

const online = useOnline();
// online.value === true when the browser has network connectivity
```

### Signature

```ts
function useOnline(): Signal<boolean>;
```

## useInterval

Runs a callback every `ms` milliseconds. Returns a signal with the tick count.
Cleanup is automatic when the scope disposes.

```ts
import { useInterval } from 'jqc';

const ticks = useInterval(() => {
  console.log('tick');
}, 1000);

// ticks.value increments every second
```

### Signature

```ts
function useInterval(callback: () => void, ms: number): Signal<number>;
```

## useTimeout

One-shot delayed timer. `ready` becomes `true` after `ms` milliseconds. Call
`reset()` to restart.

```ts
import { useTimeout } from 'jqc';

const { ready, reset } = useTimeout(3000);
// ready.value is false, becomes true after 3 seconds

// Show a notification, then auto-dismiss:
useEffect(() => {
  if (ready.value) hideNotification();
}, [ready]);
```

### Signature

```ts
function useTimeout(ms: number): {
  ready: Signal<boolean>;
  reset: () => void;
};
```

## useClickOutside

Detects clicks outside an element. Useful for closing dropdowns, modals, and
popovers.

```ts
import { useClickOutside } from 'jqc';

jqc.scope('dropdown', ($el) => {
  const open = signal(false);
  useClickOutside($el, () => { open.value = false; });
  return { open };
});
```

### Signature

```ts
function useClickOutside(
  $el: JQuery,
  callback: () => void,
): () => void;   // returns a dispose function
```

## useHover

Reactive hover state for an element.

```ts
import { useHover } from 'jqc';

const hovered = useHover($el);
// hovered.value === true when the mouse is over $el
```

### Signature

```ts
function useHover($el: JQuery): Signal<boolean>;
```

## useFocus

Reactive focus state for an element.

```ts
import { useFocus } from 'jqc';

const focused = useFocus($input);
// focused.value === true when $input has focus
```

### Signature

```ts
function useFocus($el: JQuery): Signal<boolean>;
```

## useToggle

Boolean toggle with a flip function.

```ts
import { useToggle } from 'jqc';

const [dark, toggleDark] = useToggle(false);
toggleDark(); // dark.value === true
toggleDark(); // dark.value === false
```

### Signature

```ts
function useToggle(initial?: boolean): [Signal<boolean>, () => void];
```

## usePrevious

Tracks the previous value of a source signal. Starts as `undefined`.

```ts
import { signal, usePrevious } from 'jqc';

const count = signal(0);
const prev = usePrevious(count);

count.value = 5;
// prev.value === 0

count.value = 10;
// prev.value === 5
```

### Signature

```ts
function usePrevious<T>(source: Signal<T>): Signal<T | undefined>;
```

## useCounter

Numeric counter with convenience helpers.

```ts
import { useCounter } from 'jqc';

const { count, inc, dec, reset, set } = useCounter(0);

inc();      // count.value === 1
inc(5);     // count.value === 6
dec(2);     // count.value === 4
reset();    // count.value === 0
set(42);    // count.value === 42
```

### Signature

```ts
function useCounter(initial?: number): {
  count: Signal<number>;
  inc: (by?: number) => void;
  dec: (by?: number) => void;
  reset: () => void;
  set: (n: number) => void;
};
```

## Quick Reference

| Hook | Returns | Description |
| --- | --- | --- |
| `useEffect(fn, deps)` | `() => void` | React-style effect with dependency array |
| `fixedEffect(deps, fn)` | `() => void` | Low-level fixed-subscription effect |
| `useLocalStorage(key, initial)` | `Signal<T>` | Signal persisted to localStorage |
| `useDebounce(source, ms)` | `Signal<T>` | Debounced mirror of a source signal |
| `useThrottle(source, ms)` | `Signal<T>` | Throttled mirror of a source signal |
| `useReducer(reducer, initial)` | `[Signal<S>, dispatch]` | Redux-style state + dispatch |
| `useMediaQuery(query)` | `Signal<boolean>` | Live CSS media query match |
| `useWindowSize()` | `{ width, height }` | Reactive window dimensions (both `Signal<number>`) |
| `useOnline()` | `Signal<boolean>` | Browser online/offline status |
| `useInterval(fn, ms)` | `Signal<number>` | Repeating timer with tick count |
| `useTimeout(ms)` | `{ ready, reset }` | One-shot timer (`ready` is `Signal<boolean>`) |
| `useClickOutside($el, fn)` | `() => void` | Fires callback on outside clicks |
| `useHover($el)` | `Signal<boolean>` | Hover state for an element |
| `useFocus($el)` | `Signal<boolean>` | Focus state for an element |
| `useToggle(initial?)` | `[Signal<boolean>, toggle]` | Boolean with flip function |
| `usePrevious(source)` | `Signal<T \| undefined>` | Previous value of a signal |
| `useCounter(initial?)` | `{ count, inc, dec, reset, set }` | Numeric counter with helpers |
