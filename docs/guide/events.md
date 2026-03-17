# Events

JQC provides `data-on:event` for declarative event handling with 15+ modifiers.

## Basic Usage

```html
<button data-on:click="handleClick()">Click me</button>
<input data-on:input="search = $event.target.value" />
<form data-on:submit.prevent="save()">
```

## Method vs Expression

```html
<!-- Method name — looked up in scope, called with (event, element) -->
<button data-on:click="increment">+1</button>

<!-- Expression — evaluated as a statement -->
<button data-on:click="count++">+1</button>
<button data-on:click="count = count * 2">Double</button>
```

## Modifiers

### Event Behavior

| Modifier | Effect |
|---|---|
| `.prevent` | `event.preventDefault()` |
| `.stop` | `event.stopPropagation()` |
| `.self` | Only fires if `event.target === element` |
| `.once` | Auto-removes after first trigger |

```html
<form data-on:submit.prevent="save()">
<div data-on:click.self="close()">
<button data-on:click.once="initialize()">
```

### Event Target

| Modifier | Effect |
|---|---|
| `.window` | Listen on `window` |
| `.document` | Listen on `document` |
| `.outside` | Fire when click is OUTSIDE the element |

```html
<div data-on:scroll.window="onScroll()">
<div data-on:keydown.document="onKey($event)">
<div data-show="open" data-on:click.outside="open = false">
```

### Timing

| Modifier | Effect |
|---|---|
| `.debounce` | Debounce (default 250ms) |
| `.debounce.300` | Debounce with custom ms |
| `.throttle` | Throttle (default 250ms) |
| `.throttle.100` | Throttle with custom ms |

```html
<input data-on:input.debounce.300="search($event.target.value)">
<div data-on:scroll.window.throttle.100="onScroll()">
```

### Key Modifiers

| Modifier | Key |
|---|---|
| `.enter` | Enter |
| `.escape` | Escape |
| `.space` | Space |
| `.tab` | Tab |
| `.arrow-up` | ArrowUp |
| `.arrow-down` | ArrowDown |
| `.arrow-left` | ArrowLeft |
| `.arrow-right` | ArrowRight |
| `.backspace` | Backspace |
| `.delete` | Delete |

```html
<input data-on:keydown.enter="submit()">
<div data-on:keydown.escape="close()">
<div data-on:keydown.arrow-down="next()">
```

### Modifier Keys

| Modifier | Key |
|---|---|
| `.shift` | Shift held |
| `.ctrl` | Ctrl held |
| `.alt` | Alt held |
| `.meta` | Meta/Cmd held |

```html
<div data-on:keydown.ctrl.s.window.prevent="save()">
<button data-on:click.shift="selectRange()">
```

## Combining Modifiers

Modifiers chain naturally:

```html
<!-- Debounced window scroll -->
<div data-on:scroll.window.throttle.100="updatePosition()">

<!-- Ctrl+Enter on window, prevent default -->
<div data-on:keydown.ctrl.enter.window.prevent="submit()">

<!-- Click outside, only on self -->
<div data-on:click.outside="close()">
```

## $dispatch — Child-to-Parent Events

`$dispatch` dispatches a bubbling `CustomEvent` from the current scope element. Parent scopes catch it with `data-on:eventName`.

### In HTML Expressions

```html
<div data-scope="parent" data-on:save="handleSave($event)">
  <div data-scope="child">
    <button data-on:click="$dispatch('save', { id: 123 })">Save</button>
  </div>
</div>
```

### In JavaScript

```ts
jqc.scope('child', ($el, $refs, initial, ctx) => ({
  save(id) {
    ctx.$dispatch('item-saved', { id });
  },
}));
```

`$dispatch` uses native `CustomEvent` with `bubbles: true` — no event bus, just the DOM. Access the detail in the parent via `$event.originalEvent.detail` (jQuery wraps the native event).
