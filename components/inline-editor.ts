/**
 * JQC Inline Editor — cell editing for datatable.
 *
 * Supports text, number, select, date editor types.
 * Handles commit on Enter/Tab, cancel on Escape.
 *
 * Usage:
 *   <div data-scope="inline-editor"></div>
 */

import { signal, computed } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

jqc.scope('inline-editor', (_$el, _$refs, initial) => {
  const active = signal(false);
  const value = signal('');
  const editorType = signal<'text' | 'number' | 'select' | 'date'>(initial?.editorType ?? 'text');
  const options = signal<Array<string | { value: string; label: string }>>(initial?.options ?? []);
  const rowId = signal<string | number | null>(null);
  const colKey = signal<string | null>(null);

  function open(rId: string | number, cKey: string, currentValue: any, type?: string, opts?: any[]) {
    rowId.value = rId;
    colKey.value = cKey;
    value.value = String(currentValue ?? '');
    editorType.value = (type as any) ?? 'text';
    options.value = opts ?? [];
    active.value = true;
  }

  function commit(): { rowId: any; colKey: any; value: any } | null {
    if (!active.value) return null;
    const result = {
      rowId: rowId.value,
      colKey: colKey.value,
      value: editorType.value === 'number' ? Number(value.value) : value.value,
    };
    active.value = false;
    return result;
  }

  function cancel() {
    active.value = false;
  }

  return { active, value, editorType, options, rowId, colKey, open, commit, cancel };
});

jqc.template('inline-editor', html`
  <div class="jqc-editor" data-show="active">
    <template data-if="editorType === 'select'">
      <select data-val="value"
              data-on:change="commit()"
              data-on:keydown.escape="cancel()">
        <template data-for="opt in options" data-key="opt.value || opt">
          <option data-attr:value="opt.value || opt"
                  data-text="opt.label || opt"></option>
        </template>
      </select>
    </template>
    <template data-if="editorType !== 'select'">
      <input data-val="value"
             data-attr:type="editorType"
             data-on:keydown.enter="commit()"
             data-on:keydown.escape="cancel()"
             data-on:keydown.tab="commit()" />
    </template>
  </div>
`);
