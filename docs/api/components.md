# Components API

## jqc.scope(name, factory)

Register a Tier 2 named scope.

```ts
jqc.scope('name', ($el, $refs, initial) => ({ ... }));
```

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
