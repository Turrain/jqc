# Registry API

The registry manages component and scope registration, auto-mounting, and dynamic element observation.

## registry.scope(name, factory)

Register a Tier 2 scope factory.

```ts
registry.scope('dropdown', ($el, $refs, initial) => ({ ... }));
```

## registry.component(name, definition)

Register a Tier 3 component definition.

```ts
registry.component('ui/data-table', DataTableDef);
```

## registry.componentAll(namespace, components)

Register multiple components under a namespace.

```ts
registry.componentAll('ui', { dataTable, modal, toast });
// Registers: ui/dataTable, ui/modal, ui/toast
```

## registry.boot(root?)

Auto-mount all `[data-scope]` and `[data-jqc]` elements.

```ts
registry.boot();               // scan document
registry.boot($('#app')[0]);   // scan within container
```

## registry.observe(root?)

Watch for dynamically added elements via MutationObserver.

```ts
registry.observe();
// New elements with data-scope or data-jqc are auto-mounted
```

## registry.disconnect()

Stop watching for new elements.

## registry.destroyAll()

Destroy all mounted instances.

## registry.get(name)

Get a registered component by name.
