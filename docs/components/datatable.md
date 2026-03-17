# DataTable

A headless, sortable, paginated, editable data table with default template and slot overrides.

## Quick Start

```ts
import 'jqc/components/datatable';
import { jqc, boot } from 'jqc';

jqc.init('#table', {
  columns: [
    { key: 'id', label: 'ID', sortable: true },
    { key: 'name', label: 'Name', sortable: true, editable: true },
    { key: 'email', label: 'Email', sortable: true },
  ],
  data: [
    { id: 1, name: 'Alice', email: 'alice@example.com' },
    { id: 2, name: 'Bob', email: 'bob@example.com' },
  ],
});

boot();
```

```html
<div data-scope="datatable" data-per-page="25"></div>
```

## Features

- **Sorting** — Click column headers. Toggles asc/desc.
- **Pagination** — Per-page selector, prev/next navigation.
- **Search** — Full-text search across all columns with debounce.
- **Selection** — Click rows to select. Select all checkbox. Selection bar.
- **Inline Editing** — Double-click editable cells. Enter to commit, Escape to cancel.
- **Dirty Tracking** — Changed cells highlighted. Save all / discard all.
- **Batch Edit** — Select multiple rows, edit in bulk via slide-in panel.
- **Column Resize** — Drag column borders. rAF-based, zero lag.

## Column Definition

```ts
interface ColumnDef {
  key: string;       // Row property name
  label: string;     // Header text
  width?: number;    // Column width in px
  sortable?: boolean; // Enable sorting (default: true)
  visible?: boolean;  // Show/hide (default: true)
  editable?: boolean; // Enable inline editing
  editorType?: 'text' | 'number' | 'select' | 'date';
  options?: Array<string | { value: string; label: string }>;
}
```

## Slots

| Slot | Description |
|---|---|
| `toolbar` | Search box + item count |
| `dirty-bar` | Unsaved changes bar |
| `selection-bar` | Selection count + batch edit button |
| `thead` | Table header row |
| `tbody` | Table body rows |
| `footer` | Pagination controls |
| `batch-panel` | Batch edit slide-in panel |
| `loading` | Loading state |

## Customizing

```html
<!-- Custom toolbar -->
<div data-scope="datatable">
  <template data-slot="toolbar">
    <div class="my-toolbar">
      <h2>Employees</h2>
      <input data-val="search" placeholder="Search..." />
    </div>
  </template>
</div>

<!-- Custom pagination -->
<div data-scope="datatable">
  <template data-slot="footer">
    <div>
      <button data-on:click="prevPage()">Previous</button>
      <span data-text="page + ' / ' + totalPages"></span>
      <button data-on:click="nextPage()">Next</button>
    </div>
  </template>
</div>
```

## Scope API

All signals and methods available in directive expressions:

**State:** `columns`, `rows`, `page`, `perPage`, `totalPages`, `totalCount`, `pageInfo`, `sortKey`, `sortDir`, `search`, `selectedCount`, `dirtyCount`, `loading`

**Methods:** `setSort(key)`, `setPage(n)`, `nextPage()`, `prevPage()`, `toggleSelect(id)`, `selectAll(bool)`, `clearSelection()`, `startEdit(id, key)`, `commitEdit(id, key, val)`, `cancelEdit()`, `saveAll()`, `discardAll()`, `openBatch()`, `closeBatch()`, `applyBatch()`
