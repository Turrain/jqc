# Directives

JQC directives are HTML attributes that declaratively bind your DOM to reactive state. They follow the pattern `data-<name>` or `data-<name>:<arg>`, similar to Alpine.js but built on JQC's signal-based reactivity.

All examples assume a scope is established via `data-scope` or `attach()`.

## Text & HTML

### data-text

Sets the **text content** of an element reactively. Content is auto-escaped via jQuery's `.text()`, making it safe from XSS by default.

```html
<div data-scope="greeting">
  <h1 data-text="message">Loading...</h1>
  <p data-text="`Count is ${count}`">Count is 0</p>
</div>
```

```ts
jqc.scope('greeting', () => {
  const count = signal(0);
  return {
    message: computed(() => `Hello, World!`),
    count,
  };
});
```

The initial text content (`"Loading..."`) is visible before JQC initializes and is replaced once the scope is active.

### data-html

Sets the **inner HTML** of an element reactively. Uses jQuery's `.html()`.

```html
<div data-html="richContent"></div>
```

::: danger XSS Warning
`data-html` renders **raw, unescaped HTML**. Never use it with user-supplied content. JQC logs a console warning every time `data-html` is processed. For user content, always use `data-text` instead.

```html
<!-- SAFE: auto-escaped -->
<span data-text="userInput"></span>

<!-- DANGEROUS: raw HTML injection -->
<span data-html="userInput"></span>
```
:::

## Visibility

### data-show

Toggles element visibility based on a truthy/falsy value. Uses jQuery's `.toggle()`.

```html
<div data-scope="{ loading: true, error: false }">
  <div data-show="loading" class="spinner">Loading...</div>
  <p data-show="error" class="error">Something went wrong</p>
</div>
```

When paired with `data-transition`, `data-show` automatically applies enter/leave CSS transitions instead of an abrupt show/hide. See [data-transition](#data-transition) for details.

### data-hide

The inverse of `data-show` -- hides the element when the value is truthy:

```html
<div data-scope="{ ready: false }">
  <div data-hide="ready">Waiting for data...</div>
</div>
```

::: tip data-show vs data-hide
They are logical inverses. `data-show="isReady"` is equivalent to `data-hide="!isReady"`. Use whichever reads more naturally in your template.
:::

## Conditional Rendering

### data-if

Conditionally **adds or removes elements** from the DOM. Unlike `data-show` (which toggles `display`), `data-if` completely removes elements when the condition is falsy and re-inserts them when truthy.

`data-if` **must** be placed on a `<template>` element:

```html
<div data-scope="{ isAdmin: false, isLoggedIn: true }">
  <template data-if="isLoggedIn">
    <nav class="user-nav">
      <a href="/profile">Profile</a>
      <a href="/settings">Settings</a>
    </nav>
  </template>

  <template data-if="isAdmin">
    <section class="admin-panel">
      <h2>Admin Controls</h2>
      <!-- Heavy admin UI only inserted when needed -->
    </section>
  </template>
</div>
```

::: warning Must use template
`data-if` only works on `<template>` elements. A `<template>` is not rendered by the browser, so JQC can clone its content in and out of the DOM efficiently. Using it on a regular element logs a warning and has no effect.
:::

## List Rendering

### data-for

Renders a list of elements from an iterable. Supports the syntax `item in items` or `(item, index) in items`.

#### On a template element

The most flexible approach -- the template content is cloned for each item:

```html
<div data-scope="todoApp">
  <ul>
    <template data-for="todo in todos" data-key="todo.id">
      <li>
        <span data-text="todo.text"></span>
        <button data-on:click="remove(todo.id)">Delete</button>
      </li>
    </template>
  </ul>
</div>
```

```ts
jqc.scope('todoApp', () => {
  const todos = signal([
    { id: 1, text: 'Learn JQC' },
    { id: 2, text: 'Build something' },
  ]);
  return {
    todos,
    remove: (id) => todos.update(list => list.filter(t => t.id !== id)),
  };
});
```

#### On regular elements (tables, lists)

`data-for` also works directly on elements like `<tr>`, `<th>`, `<td>`, and `<li>`. The element itself becomes the repeating template:

```html
<div data-scope="userTable">
  <table>
    <thead>
      <tr>
        <th data-for="col in columns" data-text="col.label" data-key="col.key"></th>
      </tr>
    </thead>
    <tbody>
      <tr data-for="row in rows" data-key="row.id">
        <td data-for="col in columns" data-text="row[col.key]" data-key="col.key"></td>
      </tr>
    </tbody>
  </table>
</div>
```

```ts
jqc.scope('userTable', () => {
  const columns = signal([
    { key: 'name', label: 'Name' },
    { key: 'email', label: 'Email' },
  ]);
  const rows = signal([
    { id: 1, name: 'Alice', email: 'alice@example.com' },
    { id: 2, name: 'Bob', email: 'bob@example.com' },
  ]);
  return { columns, rows };
});
```

#### Using the index variable

```html
<template data-for="(item, index) in items">
  <div>
    <span data-text="`${index + 1}. ${item}`"></span>
  </div>
</template>
```

::: tip data-key for efficient updates
Always provide `data-key` when your list items have a stable identity (like an `id` field). This lets JQC reuse and reorder existing DOM nodes instead of recreating them:

```html
<template data-for="user in users" data-key="user.id">
```

Without `data-key`, the array index is used, which causes unnecessary DOM churn when items are inserted or removed in the middle.
:::

## Two-Way Binding

### data-val

Creates a **two-way binding** between a form element and a signal. The signal updates when the user types, and the input updates when the signal changes.

```html
<div data-scope="form">
  <input data-val="name" type="text" placeholder="Your name" />
  <p>Hello, <span data-text="name">stranger</span>!</p>
</div>
```

```ts
jqc.scope('form', () => ({
  name: signal(''),
}));
```

#### Modifiers

Modifiers are appended with dots to the attribute name:

##### `.lazy`

Updates the signal only on `change` events (e.g., when the input loses focus) instead of on every keystroke:

```html
<input data-val.lazy="searchQuery" type="text" />
```

##### `.debounce.{ms}`

Debounces the input event by the specified milliseconds (default: 250ms):

```html
<!-- Update signal 300ms after the user stops typing -->
<input data-val.debounce.300="searchQuery" type="text" />
```

##### `.number`

Coerces the value to a number. Automatically applied for `type="number"` and `type="range"` inputs:

```html
<input data-val.number="age" type="text" />
```

##### `.trim`

Trims whitespace from string values:

```html
<input data-val.trim="username" type="text" />
```

Modifiers can be combined:

```html
<input data-val.lazy.trim="email" type="text" />
<input data-val.debounce.500.number="amount" type="text" />
```

::: tip Checkbox support
For checkbox inputs, `data-val` reads and writes a boolean based on the `checked` state:

```html
<input data-val="agreed" type="checkbox" />
```
:::

## Class, Attribute, Property & Style Binding

### data-class:name

Toggles a CSS class based on a truthy/falsy value:

```html
<div data-scope="{ isActive: true, isDisabled: false, hasError: false }">
  <button
    data-class:active="isActive"
    data-class:disabled="isDisabled"
    data-class:error="hasError"
  >
    Submit
  </button>
</div>
```

The class `active` is added when `isActive` is truthy and removed when falsy. Other classes on the element are not affected.

### data-attr:name

Sets or removes an HTML attribute reactively. When the value is `null`, `undefined`, or `false`, the attribute is removed. When `true`, the attribute is set as a boolean attribute (empty string):

```html
<div data-scope="{ isDisabled: true, linkUrl: '/about' }">
  <button data-attr:disabled="isDisabled">Save</button>
  <a data-attr:href="linkUrl">About</a>
  <input data-attr:placeholder="`Search ${category}...`" />
</div>
```

### data-prop:name

Sets a DOM **property** (not an HTML attribute) reactively. This is useful for properties that don't have attribute equivalents or where the property and attribute behave differently:

```html
<input data-prop:indeterminate="isPartial" type="checkbox" />
<video data-prop:currentTime="seekPosition"></video>
```

::: tip attr vs prop
Use `data-attr` for HTML attributes (things you see in the markup). Use `data-prop` for JavaScript DOM properties (things you set via `element.propName = value`). For most cases, `data-attr` is what you want.
:::

### data-css:prop

Sets a single inline CSS property reactively. Kebab-case property names are automatically converted to camelCase:

```html
<div data-scope="{ progress: 75, themeColor: '#3b82f6' }">
  <div
    data-css:width="`${progress}%`"
    data-css:background-color="themeColor"
    class="progress-bar"
  ></div>
</div>
```

## Event Handling

### data-on:event

Binds a DOM event listener to a method or expression:

```html
<div data-scope="counter">
  <!-- Call a scope method -->
  <button data-on:click="increment">+1</button>

  <!-- Inline expression -->
  <button data-on:click="count++">+1</button>

  <!-- Access $event and $el -->
  <input data-on:input="handleInput($event, $el)" />
</div>
```

Within inline expressions, two special variables are available:
- `$event` -- the jQuery event object
- `$el` -- the raw DOM element that triggered the event

#### Event modifiers

Modifiers are chained with dots after the event name:

##### `.prevent`

Calls `event.preventDefault()`:

```html
<form data-on:submit.prevent="handleSubmit">
  <!-- Form won't reload the page -->
</form>
```

##### `.stop`

Calls `event.stopPropagation()`:

```html
<div data-on:click="closeModal">
  <div data-on:click.stop="doNothing">
    <!-- Click here won't trigger closeModal -->
  </div>
</div>
```

##### `.self`

Only triggers if `event.target` is the element itself (not a child):

```html
<div data-on:click.self="close" class="modal-backdrop">
  <div class="modal-content">
    <!-- Clicking content won't trigger close -->
  </div>
</div>
```

##### `.once`

Removes the listener after the first invocation:

```html
<button data-on:click.once="initialize">Initialize (one time only)</button>
```

##### `.outside`

Triggers when the event occurs **outside** the element. The listener is placed on `document`:

```html
<div data-on:click.outside="closeDropdown" class="dropdown">
  <!-- Click anywhere outside this div triggers closeDropdown -->
</div>
```

##### `.window`

Attaches the listener to `window` instead of the element:

```html
<div data-on:scroll.window="handleScroll"></div>
<div data-on:resize.window="handleResize"></div>
```

##### `.document`

Attaches the listener to `document` instead of the element:

```html
<div data-on:keydown.document="handleGlobalKey"></div>
```

##### `.debounce.{ms}`

Debounces the handler by the specified milliseconds (default: 250ms):

```html
<input data-on:input.debounce.300="search" type="text" />
```

##### `.throttle.{ms}`

Throttles the handler by the specified milliseconds (default: 250ms):

```html
<div data-on:scroll.window.throttle.100="handleScroll"></div>
```

#### Key modifiers

For keyboard events (`keydown`, `keyup`, `keypress`), add key modifiers to filter by specific keys:

```html
<!-- Single keys -->
<input data-on:keydown.enter="submitForm" />
<input data-on:keydown.escape="cancelEdit" />
<input data-on:keydown.space="togglePlay" />
<input data-on:keydown.tab="nextField" />

<!-- Arrow keys -->
<div data-on:keydown.arrow-up="moveUp"></div>
<div data-on:keydown.arrow-down="moveDown"></div>
<div data-on:keydown.arrow-left="moveLeft"></div>
<div data-on:keydown.arrow-right="moveRight"></div>

<!-- Delete keys -->
<input data-on:keydown.backspace="deletePrev" />
<input data-on:keydown.delete="deleteNext" />
```

#### System modifier keys

Require a system modifier key to be held:

```html
<input data-on:keydown.ctrl.enter="submitForm" />
<button data-on:click.meta="openInNewTab">Link</button>
<div data-on:keydown.shift.arrow-up="selectUp"></div>
<input data-on:keydown.alt.backspace="deleteWord" />
```

#### Combining modifiers

Modifiers stack freely:

```html
<!-- Prevent default, stop propagation, debounce 200ms -->
<form data-on:submit.prevent.stop.debounce.200="handleSubmit">

<!-- Listen on window, throttle, and only on Escape -->
<div data-on:keydown.window.escape="closeAll"></div>
```

## Transitions

### data-transition

Adds CSS transitions to `data-show` visibility changes. Without it, show/hide is instant.

#### Default transition

A bare `data-transition` attribute applies a built-in fade+scale animation:

```html
<div data-show="isOpen" data-transition>
  This fades in/out with a subtle scale effect
</div>
```

The default classes applied:
- **Enter**: `transition ease-out duration-150` + `opacity-0 scale-95` to `opacity-100 scale-100`
- **Leave**: `transition ease-in duration-100` + `opacity-100 scale-100` to `opacity-0 scale-95`

#### Custom transition classes

For full control, specify enter/leave classes using sub-attributes. This works naturally with Tailwind CSS or any utility class system:

```html
<div
  data-show="isVisible"
  data-transition:enter="transition ease-out duration-200"
  data-transition:enter-start="opacity-0 -translate-y-2"
  data-transition:enter-end="opacity-100 translate-y-0"
  data-transition:leave="transition ease-in duration-150"
  data-transition:leave-start="opacity-100 translate-y-0"
  data-transition:leave-end="opacity-0 -translate-y-2"
>
  Slide-and-fade dropdown content
</div>
```

## Teleport

### data-teleport

Moves content to a different location in the DOM. Must be on a `<template>` element. The `expression` is a CSS selector for the target container:

```html
<div data-scope="modal">
  <button data-on:click="open = true">Open Modal</button>

  <template data-teleport="#modal-container">
    <template data-if="open">
      <div class="modal-overlay" data-on:click.self="open = false">
        <div class="modal-content">
          <h2>Teleported Modal</h2>
          <p data-text="message">Hello from the modal!</p>
          <button data-on:click="open = false">Close</button>
        </div>
      </div>
    </template>
  </template>
</div>

<!-- Somewhere else in the page -->
<div id="modal-container"></div>
```

Directives on the teleported content still bind to the original scope. This is useful for modals, tooltips, and popovers that need to break out of overflow or z-index stacking contexts.

::: warning Teleport restrictions
Teleporting to `<head>`, `<body>`, `<html>`, `<script>`, or `<style>` elements is blocked for security.
:::

## Refs

### data-ref

Marks an element with a name so it can be accessed from the scope as `$refs.name`:

```html
<div data-scope="player">
  <canvas data-ref="canvas" width="800" height="600"></canvas>
  <input data-ref="volumeSlider" type="range" min="0" max="100" />
  <span data-ref="status">Ready</span>
</div>
```

```ts
jqc.scope('player', ($el, $refs) => {
  // $refs.canvas is a jQuery object wrapping the <canvas>
  const ctx = ($refs.canvas[0] as HTMLCanvasElement).getContext('2d');

  // $refs.volumeSlider, $refs.status, etc.
  $refs.status.text('Playing');

  return { /* ... */ };
});
```

Refs are collected before the scope factory runs, so they are available immediately in setup code.

## Utility Directives

### data-cloak

Prevents the flash of unstyled/uninitialized content. The attribute is automatically removed after JQC processes the element. Pair it with a CSS rule:

```css
[data-cloak] {
  display: none !important;
}
```

```html
<div data-scope="dashboard" data-cloak>
  <!-- Hidden until JQC initializes, then revealed -->
  <h1 data-text="title">Dashboard</h1>
</div>
```

::: tip
Add the `[data-cloak] { display: none !important; }` rule to your global CSS so it takes effect before any JavaScript loads.
:::

### data-ignore

Tells JQC to skip this element and all its descendants during directive processing. Useful for embedding third-party widgets or templates that use `data-*` attributes for their own purposes:

```html
<div data-scope="myApp">
  <h1 data-text="title">My App</h1>

  <!-- JQC will not process anything inside this div -->
  <div data-ignore>
    <div data-some-other-library="config">
      <!-- Third-party widget markup -->
    </div>
  </div>
</div>
```

## Expressions

Directive values support full JavaScript expressions, not just simple property names. JQC validates all expressions through an AST-based security sandbox before execution.

```html
<!-- Ternary -->
<span data-text="count > 0 ? 'Positive' : 'Zero or negative'"></span>

<!-- Template literals -->
<span data-text="`${firstName} ${lastName}`"></span>

<!-- Method calls -->
<span data-text="items.filter(i => i.active).length"></span>

<!-- Math -->
<div data-css:width="`${(progress / total) * 100}%`"></div>

<!-- Comparison -->
<button data-attr:disabled="items.length === 0">Submit</button>
```

::: warning Expression security
JQC parses and validates every expression using an AST walker. The following are **blocked**:
- Access to `window`, `document`, `globalThis`, `eval`, `Function`
- `import()` and module access
- Property names like `constructor`, `__proto__`, `prototype`
- Arrow functions and function creation inside expressions

Only safe, side-effect-free operations are permitted in binding expressions. Inline statements (assignments, increments) are allowed only inside `data-on:` event handlers.
:::

## Directive Reference

| Directive | Purpose | Example |
|---|---|---|
| `data-text` | Set text content | `data-text="message"` |
| `data-html` | Set inner HTML (unsafe) | `data-html="richContent"` |
| `data-show` | Show/hide (display toggle) | `data-show="isVisible"` |
| `data-hide` | Hide/show (inverse of show) | `data-hide="isLoading"` |
| `data-if` | Conditional DOM insert/remove | `data-if="isLoggedIn"` |
| `data-for` | List rendering | `data-for="item in items"` |
| `data-val` | Two-way form binding | `data-val="username"` |
| `data-class:name` | Toggle CSS class | `data-class:active="isActive"` |
| `data-attr:name` | Set/remove HTML attribute | `data-attr:href="url"` |
| `data-prop:name` | Set DOM property | `data-prop:indeterminate="partial"` |
| `data-css:prop` | Set inline CSS property | `data-css:color="themeColor"` |
| `data-on:event` | Bind event listener | `data-on:click="handleClick"` |
| `data-transition` | CSS transition on show/hide | `data-transition` |
| `data-teleport` | Move content to another element | `data-teleport="#modals"` |
| `data-ref` | Name element for `$refs` access | `data-ref="myInput"` |
| `data-cloak` | Hide until initialized | `data-cloak` |
| `data-ignore` | Skip directive processing | `data-ignore` |
