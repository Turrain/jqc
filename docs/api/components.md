# Components API

## jqc.scope(name, factory)

Register a Tier 2 named scope.

```ts
jqc.scope('name', ($el, $refs, initial, ctx) => ({ ... }));
```

The 4th argument `ctx: ScopeContext` is optional — existing 3-arg factories continue to work.

## jqc.template(name, html)

Register a default template for auto-render.

```ts
jqc.template('name', html`<div>...</div>`);
```

## jqc.init(element, data)

Pass initial data via JS (no HTML attributes).

```ts
jqc.init('#el', { columns: [...], data: [...] });
```

## attach(selector, setup)

Attach a scope to existing DOM.

```ts
const instance = attach('#counter', () => ({
  count: signal(0),
  inc: () => count.update(n => n + 1),
}));
instance.destroy();
```

## boot(root?)

Auto-discover and mount all `[data-scope]` and `[data-jqc]` elements.

```ts
const instances = boot(); // or boot(document.getElementById('app'))
```

## define(options)

Define a Tier 3 component with full lifecycle.

```ts
const Counter = define({
  name: 'counter',
  props: { initial: { type: 'number', default: 0 } },
  styles: css`& { display: flex; }`,
  render: () => html`<span data-ref="value">0</span>`,
  setup(ctx) { ... },
  middleware: [logger(), persist('counter')],
});
const instance = Counter.mount($('#el'));
instance.setProps({ initial: 10 });
instance.destroy();
```

## ScopeContext

Available as the 4th argument in Tier 2 scope factories:

| Method | Description |
|---|---|
| `ctx.onMount(fn)` | Run after directives processed. Return a cleanup fn. |
| `ctx.onDestroy(fn)` | Run when the scope is destroyed |
| `ctx.provide(key, value)` | Provide to descendant scopes |
| `ctx.inject(key, fallback?)` | Inject from ancestor scope |
| `ctx.$dispatch(name, detail?)` | Dispatch bubbling CustomEvent |
| `ctx.$parent` | Nearest ancestor scope (live getter, or null) |

```ts
jqc.scope('child', ($el, $refs, initial, ctx) => {
  ctx.onMount(() => {
    console.log('mounted');
    return () => console.log('cleanup');
  });
  ctx.provide('key', signal('value'));
  const parentVal = ctx.inject('key', 'fallback');
  return {
    save() { ctx.$dispatch('saved', { id: 1 }); },
  };
});
```

`$dispatch` is also available in HTML expressions for all scopes (Tier 1 and 2):

```html
<button data-on:click="$dispatch('save', { id: 42 })">Save</button>
```

## ComponentContext

Available inside `define()` setup:

| Method | Description |
|---|---|
| `ctx.signal(value)` | Scoped signal |
| `ctx.computed(fn)` | Scoped computed |
| `ctx.effect(fn)` | Scoped effect |
| `ctx.use(composable)` | Use composable |
| `ctx.bind(sel, method, getter)` | Bind to DOM |
| `ctx.$refs.name` | Named refs |
| `ctx.on(event, sel, handler)` | Delegated event |
| `ctx.emit(event, ...args)` | Component event |
| `ctx.listen(event, fn)` | Subscribe to event |
| `ctx.provide(key, value)` | Provide to descendants |
| `ctx.inject(key, fallback?)` | Inject from ancestor |
| `ctx.props` | Reactive props |
| `ctx.cssVar(name, getter)` | Reactive CSS variable |
| `ctx.onMount(fn)` | Mount hook |
| `ctx.onDestroy(fn)` | Destroy hook |

## registry

Enhanced component registry.

```ts
registry.scope('name', factory);
registry.component('ui/table', TableDef);
registry.componentAll('ui', { table, modal });
registry.boot();
registry.observe(); // MutationObserver for dynamic elements
registry.disconnect();
registry.destroyAll();
```
