# Expressions

All JQC directives support full JavaScript expressions, not just simple key lookup.

## Basic Expressions

```html
<!-- Ternary -->
<span data-text="count > 0 ? 'Positive' : 'Non-positive'"></span>

<!-- Logical operators -->
<div data-show="items.length > 0 && !loading"></div>

<!-- Arithmetic -->
<span data-text="price * quantity"></span>

<!-- Template literals -->
<span data-text="`Hello, ${name}!`"></span>

<!-- Comparison -->
<div data-class:highlight="count % 2 === 0"></div>
```

## How It Works

Expressions are compiled once via `new Function()` and cached. The scope proxy auto-unwraps signals, so `count` in an expression reads `count.value` transparently.

```html
<!-- These are equivalent: -->
<span data-text="count"></span>
<!-- Behind the scenes: evaluate → resolve(scope, 'count') → scope.count.value -->

<span data-text="count * 2"></span>
<!-- Behind the scenes: compile once → with(proxy){ return(count * 2) } -->
<!-- proxy.count → unwraps signal → count.value * 2 -->
```

## Statements in Event Handlers

Event handlers (`data-on:*`) support statements — assignments, increments, multiple expressions:

```html
<button data-on:click="count++">Increment</button>
<button data-on:click="count = 0">Reset</button>
<button data-on:click="count = count * 2">Double</button>

<!-- Multiple statements -->
<select data-on:change="perPage = Number($event.target.value); page = 1">

<!-- Ternary with side effect -->
<th data-on:click="col.sortable ? setSort(col.key) : null">
```

## Event Variables

Inside `data-on:*` handlers, two special variables are available:

| Variable | Description |
|---|---|
| `$event` | The jQuery event object |
| `$el` | The DOM element |

```html
<input data-on:input="search = $event.target.value" />
<div data-on:click="handleClick($event, $el)" />
```

## Allowed Globals

Expressions can access safe globals:

| Allowed | Examples |
|---|---|
| Math | `Math.max(a, b)`, `Math.round(n)` |
| JSON | `JSON.stringify(obj)` |
| Number, String, Boolean | `Number('42')`, `String(val)` |
| Object (safe subset) | `Object.keys(obj)`, `Object.entries(obj)` |
| Array (safe subset) | `Array.isArray(val)`, `Array.from(iter)` |
| Date, RegExp, Map, Set | `new Date()` is blocked, but `Date` type checks work |
| console | `console.log(val)` |

## Blocked (Security)

The expression sandbox blocks access to dangerous globals and patterns:

```html
<!-- All blocked — return undefined or are rejected by AST validation -->
window, document, fetch, eval, Function
globalThis, process, require, module
setTimeout, setInterval, localStorage
Proxy, Reflect, XMLHttpRequest

<!-- Prototype chain attacks blocked -->
obj.constructor          <!-- blocked by AST + proxy -->
obj['const' + 'ructor']  <!-- blocked by AST (string concat in computed key) -->
obj.__proto__            <!-- blocked by AST + proxy -->

<!-- Function creation blocked -->
(() => 1)()              <!-- blocked by AST -->
(function(){})()         <!-- blocked by AST -->
new Date()               <!-- blocked by AST (NewExpression) -->
```

## Computed Property Access

```html
<!-- Allowed: simple identifier key -->
<span data-text="obj[key]"></span>

<!-- Allowed: member expression key -->
<span data-text="row[col.key]"></span>

<!-- Allowed: numeric literal -->
<span data-text="items[0]"></span>

<!-- Allowed: string literal -->
<span data-text="obj['name']"></span>

<!-- Blocked: string concatenation -->
<span data-text="obj['con' + 'structor']"></span>

<!-- Blocked: function call as key -->
<span data-text="obj[getKey()]"></span>
```
