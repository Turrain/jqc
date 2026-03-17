# Hooks API

## fixedEffect(deps, fn)

Fixed-dependency effect. 1.3x faster than `effect()` — skips re-tracking on each run.

```ts
const stop = fixedEffect([count, page], () => {
  fetchData(count.value, page.value);
});
```

## useEffect(fn, deps)

React-style effect. Uses `fixedEffect` internally when all deps are signals.

```ts
useEffect(() => { ... }, [count]);  // re-runs when count changes
useEffect(() => { ... }, []);       // runs once (mount)
```

## All Hooks

| Hook | Returns | Description |
|---|---|---|
| `fixedEffect(deps, fn)` | `() => void` | Fast fixed-dep effect |
| `useEffect(fn, deps)` | `() => void` | React-style with dep array |
| `useLocalStorage(key, initial)` | `Signal<T>` | localStorage-backed signal |
| `useDebounce(signal, ms)` | `Signal<T>` | Debounced value |
| `useThrottle(signal, ms)` | `Signal<T>` | Throttled value |
| `useReducer(reducer, initial)` | `[Signal<S>, dispatch]` | Redux-style |
| `useMediaQuery(query)` | `Signal<boolean>` | CSS media query |
| `useWindowSize()` | `{ width, height }` | Window dimensions |
| `useOnline()` | `Signal<boolean>` | Online/offline |
| `useInterval(fn, ms)` | `Signal<number>` | Auto-cleanup interval |
| `useTimeout(ms)` | `{ ready, reset }` | One-shot delay |
| `useClickOutside($el, fn)` | `() => void` | Click outside |
| `useHover($el)` | `Signal<boolean>` | Hover state |
| `useFocus($el)` | `Signal<boolean>` | Focus state |
| `useToggle(initial?)` | `[Signal, toggle]` | Boolean toggle |
| `usePrevious(signal)` | `Signal<T?>` | Previous value |
| `useCounter(initial?)` | `{ count, inc, dec, reset, set }` | Counter |
