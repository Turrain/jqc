# Slots & Auto-Render

Scopes can register default templates that auto-render when the scope element is empty. Users override specific parts with named slots.

## Registering a Template

```ts
import { jqc, signal, html } from 'jqc';

jqc.scope('card', () => ({
  title: signal(''),
  body: signal(''),
}));

jqc.template('card', html`
  <div data-slot="header" class="card-header">
    <h3 data-text="title"></h3>
  </div>
  <div data-slot="body" class="card-body">
    <p data-text="body"></p>
  </div>
  <div data-slot="footer" class="card-footer">
    <button>OK</button>
  </div>
`);
```

## Zero-Config Usage

When the scope element is empty, the default template renders automatically:

```html
<div data-scope="card" data-title="Hello" data-body="World"></div>
<!-- Renders the full card with header, body, and footer -->
```

## Overriding Slots

Use `<template data-slot="name">` to replace specific parts:

```html
<div data-scope="card" data-title="Confirm" data-body="Are you sure?">
  <template data-slot="footer">
    <div class="card-footer">
      <button class="btn-danger">Delete</button>
      <button class="btn-secondary">Cancel</button>
    </div>
  </template>
</div>
```

Only the footer is replaced. The header and body render from defaults.

## How It Works

1. JQC checks if the scope element is empty (or only has `<template data-slot>` children)
2. If a default template is registered, it's parsed via `<template>` element (preserves table structure)
3. User-defined `<template data-slot="name">` elements replace matching `data-slot` markers in the default template
4. The merged template is injected into the scope element
5. The scope factory runs
6. Directives are processed on the injected content

::: tip Template Parsing
JQC uses `document.createElement('template')` for parsing default templates. This preserves `<table>`, `<tr>`, `<th>`, `<td>` structure and their `data-*` attributes — unlike `innerHTML` on a `<div>` which applies browser table restructuring rules.
:::

## Real-World Example: DataTable

```ts
jqc.template('datatable', html`
  <div data-slot="toolbar" class="dt-toolbar">
    <input type="text" data-val="search" placeholder="Search..." />
    <span data-text="totalCount + ' items'"></span>
  </div>

  <div class="dt-wrapper">
    <table>
      <thead data-slot="thead">
        <tr>
          <th data-for="col in visibleColumns" data-key="col.key"
              data-text="col.label"
              data-on:click="setSort(col.key)"></th>
        </tr>
      </thead>
      <tbody data-slot="tbody">
        <tr data-for="row in rows" data-key="row.id">
          <td data-for="col in visibleColumns" data-key="col.key"
              data-text="getValue(row, col.key)"></td>
        </tr>
      </tbody>
    </table>
  </div>

  <div data-slot="footer" class="dt-footer">
    <span data-text="pageInfo"></span>
    <button data-on:click="prevPage()">Prev</button>
    <button data-on:click="nextPage()">Next</button>
  </div>
`);
```

Users get a working datatable with zero HTML:

```html
<div data-scope="datatable"></div>
```

Or customize the toolbar:

```html
<div data-scope="datatable">
  <template data-slot="toolbar">
    <div class="my-toolbar">
      <h2>Employee Directory</h2>
      <input data-val="search" placeholder="Filter..." />
    </div>
  </template>
</div>
```
