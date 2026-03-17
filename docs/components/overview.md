# Components

JQC ships headless UI components with default templates and slot overrides.

## Available Components

| Component | Import | Description |
|---|---|---|
| [DataTable](/components/datatable) | `components/datatable` | Sortable, paginated, editable table |
| [Calendar](/components/calendar) | `calendar` | Date grid with month navigation |
| [Toast](/components/toast) | `components/toast` | Notification toasts |

## Using Components

```ts
// Import the component (registers its scope + template)
import 'jqc/components/datatable';

// Pass data and boot
jqc.init('#table', { columns, data });
boot();
```

```html
<!-- Zero config — auto-renders from default template -->
<div data-scope="datatable" data-per-page="25"></div>

<!-- Or override slots -->
<div data-scope="datatable">
  <template data-slot="footer">
    <div class="my-footer">Custom pagination</div>
  </template>
</div>
```

## Creating Your Own

```ts
// 1. Register scope
jqc.scope('my-component', ($el, $refs, initial) => {
  return { /* signals + methods */ };
});

// 2. Register default template (optional)
jqc.template('my-component', html`
  <div data-slot="header">...</div>
  <div data-slot="body">...</div>
`);
```
