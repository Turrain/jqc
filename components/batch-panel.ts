/**
 * JQC Batch Panel — bulk edit selected rows.
 *
 * Opens an overlay where users edit fields common to all selected rows.
 * Shows mixed/identical value indicators.
 *
 * Usage:
 *   <div data-scope="batch-panel"></div>
 */

import { signal, computed } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

jqc.scope('batch-panel', (_$el, _$refs, initial) => {
  const open = signal(false);
  const columns = signal<Array<{ key: string; label: string; editable?: boolean; editorType?: string; options?: any[] }>>(initial?.columns ?? []);
  const selectedRows = signal<Array<Record<string, any>>>([]);
  const changes = signal<Record<string, any>>({});

  const editableColumns = computed(() => columns.value.filter(c => c.editable));

  // For each column, compute if values are mixed across selected rows
  function isMixed(key: string): boolean {
    const rows = selectedRows.value;
    if (rows.length < 2) return false;
    const first = rows[0][key];
    return rows.some(r => r[key] !== first);
  }

  function getCommonValue(key: string): any {
    const rows = selectedRows.value;
    if (!rows.length) return '';
    return rows[0][key];
  }

  function setChange(key: string, value: any) {
    changes.value = { ...changes.value, [key]: value };
  }

  function show(rows: Array<Record<string, any>>) {
    selectedRows.value = rows;
    changes.value = {};
    open.value = true;
  }

  function close() {
    open.value = false;
    changes.value = {};
  }

  function apply(): Record<string, any> {
    const result = { ...changes.value };
    close();
    return result;
  }

  const changeCount = computed(() => Object.keys(changes.value).length);

  return {
    open, columns, selectedRows, changes, editableColumns,
    changeCount, isMixed, getCommonValue, setChange, show, close, apply,
  };
});

jqc.template('batch-panel', html`
  <div class="jqc-batch-overlay" data-show="open" data-on:click.self="close()">
    <div class="jqc-batch-panel">
      <div class="jqc-batch-header">
        <strong data-text="'Batch edit — ' + selectedRows.length + ' rows'"></strong>
        <button data-on:click="close()">&times;</button>
      </div>
      <div data-slot="batch-fields" class="jqc-batch-fields">
        <template data-for="col in editableColumns" data-key="col.key">
          <div class="jqc-batch-field">
            <label data-text="col.label"></label>
            <template data-if="isMixed(col.key)">
              <small class="jqc-batch-mixed">Mixed values</small>
            </template>
            <input type="text" data-on:input="setChange(col.key, $event.target.value)"
                   data-attr:placeholder="isMixed(col.key) ? '(mixed)' : getCommonValue(col.key)" />
          </div>
        </template>
      </div>
      <div class="jqc-batch-footer">
        <button data-on:click="close()">Cancel</button>
        <button data-on:click="apply()" class="jqc-batch-apply"
                data-attr:disabled="changeCount === 0"
                data-text="'Apply ' + changeCount + ' changes'"></button>
      </div>
    </div>
  </div>
`);
