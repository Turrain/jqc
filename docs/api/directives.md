# Directives API

## Binding

| Directive | Effect |
|---|---|
| `data-text="expr"` | `$el.text(value)` |
| `data-html="expr"` | `$el.html(value)` ⚠️ XSS risk |
| `data-show="expr"` | `$el.toggle(!!value)` |
| `data-hide="expr"` | `$el.toggle(!value)` |
| `data-class:name="expr"` | `$el.toggleClass(name, !!value)` |
| `data-attr:name="expr"` | `$el.attr(name, value)` |
| `data-prop:name="expr"` | `$el.prop(name, value)` |
| `data-css:prop="expr"` | `$el.css(prop, value)` |

## Two-Way

| Directive | Effect |
|---|---|
| `data-val="key"` | Signal ↔ input value |
| `data-val.lazy="key"` | Update on `change` (not `input`) |
| `data-val.debounce.300="key"` | Debounced update |
| `data-val.number="key"` | Coerce to Number |
| `data-val.trim="key"` | Trim whitespace |

## Control Flow

| Directive | Effect |
|---|---|
| `data-if="expr"` | Add/remove template content |
| `data-for="item in items"` | Repeat template/element per item |
| `data-key="expr"` | Stable identity for data-for diffing |

## Events

`data-on:event.modifier="expression"`

See [Events guide](/guide/events) for all 15+ modifiers.

## Structural

| Directive | Effect |
|---|---|
| `data-ref="name"` | Collected into `$refs.name` |
| `data-transition` | CSS transition on show/hide |
| `data-teleport="selector"` | Move template content to target |
| `data-cloak` | Removed after initialization |
| `data-ignore` | Skip directive processing for subtree |
| `data-scope="expr"` | Create reactive scope |
| `data-slot="name"` | Override template slot |

## registerDirective(name, processor)

Register a custom directive:

```ts
registerDirective('tooltip', ($el, { expression }, scope, disposeList) => {
  disposeList.push(
    effect(() => $el.attr('title', evaluate(scope, expression))),
  );
});
```
