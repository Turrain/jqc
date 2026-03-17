# Stores API

## writable(initial)

```ts
const auth = writable<User | null>(null);
auth.set(user);
auth.update(u => ({ ...u, name: 'New' }));
auth.reset(); // back to null
auth.value;   // read (auto-tracks)
auth.peek();  // read (no tracking)
auth.subscribe(fn); // manual subscription
```

## readable(initial, start?)

```ts
const clock = readable(new Date(), (set) => {
  const id = setInterval(() => set(new Date()), 1000);
  return () => clearInterval(id);
});
```

## derived(stores, fn)

```ts
const fullName = derived([first, last], ([f, l]) => `${f} ${l}`);
```

## produce(recipe)

```ts
todos.update(produce(draft => { draft[0].done = true; }));
```
