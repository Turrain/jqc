/**
 * JQC Column Settings — toggle visibility, reorder columns.
 *
 * Designed to work alongside the datatable scope.
 * Reads/writes the parent datatable's columns signal.
 *
 * Usage:
 *   <div data-scope="column-settings" data-open="false"></div>
 */

import { signal, computed } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

jqc.scope('column-settings', (_$el, _$refs, initial) => {
  const open = signal(initial?.open ?? false);
  // columns signal is expected to be passed/shared from parent datatable
  const columns = signal<Array<{ key: string; label: string; visible?: boolean }>>(initial?.columns ?? []);

  function toggle() { open.value = !open.value; }
  function close() { open.value = false; }

  function toggleColumn(key: string) {
    columns.value = columns.value.map(c =>
      c.key === key ? { ...c, visible: !(c.visible ?? true) } : c
    );
  }

  function moveColumn(fromIdx: number, toIdx: number) {
    const cols = [...columns.value];
    const [moved] = cols.splice(fromIdx, 1);
    cols.splice(toIdx, 0, moved);
    columns.value = cols;
  }

  function resetColumns(defaults: any[]) {
    columns.value = defaults.map(c => ({ ...c }));
  }

  const visibleCount = computed(() => columns.value.filter(c => c.visible !== false).length);

  return { open, columns, visibleCount, toggle, close, toggleColumn, moveColumn, resetColumns };
});

jqc.template('column-settings', html`
  <div class="jqc-col-settings" data-show="open">
    <div class="jqc-col-settings-header">
      <strong>Columns</strong>
      <span data-text="visibleCount + '/' + columns.length + ' visible'"></span>
      <button data-on:click="close()">&times;</button>
    </div>
    <div class="jqc-col-settings-list">
      <template data-for="(col, idx) in columns" data-key="col.key">
        <label class="jqc-col-item">
          <input type="checkbox"
                 data-attr:checked="col.visible !== false"
                 data-on:change="toggleColumn(col.key)" />
          <span data-text="col.label"></span>
        </label>
      </template>
    </div>
  </div>
`);
