/**
 * JQC Headless DataTable — Tier 2 scope.
 *
 * Pure data + behavior. Zero markup. Zero styles.
 * All rendering is done via data-* directives in HTML.
 *
 * Features:
 *   - Sorting (multi-type: string, number, date)
 *   - Pagination (page, perPage, total)
 *   - Search (client-side full-text)
 *   - Column visibility toggle
 *   - Row selection (single, multi, all)
 *   - Inline cell editing (dirty tracking)
 *   - Grouping with collapse
 *   - Server-side mode (fetch on sort/page/search)
 *   - Keyboard navigation (arrow keys, enter to edit)
 *   - Density (compact/cozy/comfortable)
 *
 * Usage:
 *   <div data-scope="datatable" data-per-page="25">
 *     ...HTML owns the structure...
 *   </div>
 */

import { signal, computed, batch } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';
import { fixedEffect } from '../src/hooks';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface ColumnDef {
  key: string;
  label: string;
  width?: number;
  sortable?: boolean;
  visible?: boolean;
  editable?: boolean;
  editorType?: 'text' | 'number' | 'select' | 'date';
  options?: Array<string | { value: string; label: string }>;
  groupable?: boolean;
  render?: (value: any, row: RowData) => string;
  getValue?: (row: RowData) => any;
}

export interface RowData {
  id: string | number;
  [key: string]: any;
}

export type SortDir = 'asc' | 'desc';

export interface FetchParams {
  page: number;
  perPage: number;
  sortKey: string | null;
  sortDir: SortDir;
  search: string;
}

export interface FetchResult {
  data: RowData[];
  total: number;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function defaultCompare(a: any, b: any, dir: SortDir): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') {
    return dir === 'asc' ? a - b : b - a;
  }
  const sa = String(a).toLowerCase();
  const sb = String(b).toLowerCase();
  return dir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
}

// ─────────────────────────────────────────────
// Scope registration
// ─────────────────────────────────────────────

jqc.scope('datatable', (_$el, _$refs, initial) => {
  // ── Core state ──
  const columns = signal<ColumnDef[]>(initial?.columns ?? []);
  const data = signal<RowData[]>(initial?.data ?? []);
  const page = signal(initial?.page ?? 1);
  const perPage = signal(initial?.perPage ?? 25);
  const sortKey = signal<string | null>(initial?.sortKey ?? null);
  const sortDir = signal<SortDir>(initial?.sortDir ?? 'asc');
  const search = signal('');
  const groupBy = signal<string | null>(null);
  const collapsedGroups = signal<Set<string>>(new Set());
  const density = signal<'compact' | 'cozy' | 'comfortable'>(initial?.density ?? 'cozy');
  const loading = signal(false);

  // ── Selection ──
  const selectedIds = signal<Set<string | number>>(new Set());
  const selectedCount = computed(() => selectedIds.value.size);

  // ── Editing ──
  const editingRowId = signal<string | number | null>(null);
  const editingColKey = signal<string | null>(null);
  const dirtyData = signal<Map<string | number, Record<string, any>>>(new Map());
  const dirtyCount = computed(() => {
    let c = 0;
    dirtyData.value.forEach(obj => c += Object.keys(obj).length);
    return c;
  });

  // ── Batch edit ──
  const batchOpen = signal(false);
  const batchChanges = signal<Record<string, any>>({});
  const batchChangeCount = computed(() => Object.keys(batchChanges.value).length);

  const editableColumns = computed(() => columns.value.filter(c => c.editable));

  function openBatch() {
    if (selectedIds.value.size === 0) return;
    batchChanges.value = {};
    batchOpen.value = true;
  }

  function closeBatch() {
    batchOpen.value = false;
    batchChanges.value = {};
  }

  function setBatchChange(key: string, value: any) {
    batchChanges.value = { ...batchChanges.value, [key]: value };
  }

  function applyBatch() {
    const changes = batchChanges.value;
    if (Object.keys(changes).length === 0) return;
    const sel = selectedIds.value;
    const newDirty = new Map(dirtyData.value);
    sel.forEach(id => {
      if (!newDirty.has(id)) newDirty.set(id, {});
      const d = newDirty.get(id)!;
      for (const [k, v] of Object.entries(changes)) {
        d[k] = v;
      }
    });
    dirtyData.value = newDirty;
    closeBatch();
  }

  function isBatchMixed(key: string): boolean {
    const sel = selectedIds.value;
    const rows = data.value.filter(r => sel.has(r.id));
    if (rows.length < 2) return false;
    const first = getValue(rows[0], key);
    return rows.some(r => getValue(r, key) !== first);
  }

  function getBatchCommonValue(key: string): any {
    const sel = selectedIds.value;
    const row = data.value.find(r => sel.has(r.id));
    return row ? getValue(row, key) : '';
  }

  // ── Focus (keyboard nav) ──
  const focusRowId = signal<string | number | null>(null);
  const focusColKey = signal<string | null>(null);

  // ── Server mode ──
  const serverMode = signal(false);
  const serverTotal = signal<number | null>(null);

  // Reset page when search changes
  let _prevSearch = '';
  fixedEffect([search], () => {
    const q = search.value;
    if (q !== _prevSearch) {
      _prevSearch = q;
      page.value = 1;
    }
  });

  // ── Derived: filtered data ──
  const filtered = computed(() => {
    if (serverMode.value && serverTotal.value !== null) return data.value;

    let d = [...data.value];

    // Search
    const q = search.value.toLowerCase();
    if (q) {
      const cols = columns.value;
      d = d.filter(row =>
        cols.some(c => {
          const v = c.getValue ? c.getValue(row) : row[c.key];
          return String(v ?? '').toLowerCase().includes(q);
        })
      );
    }

    // Sort
    const sk = sortKey.value;
    if (sk) {
      const dir = sortDir.value;
      const col = columns.value.find(c => c.key === sk);
      d.sort((a, b) => {
        const va = col?.getValue ? col.getValue(a) : a[sk];
        const vb = col?.getValue ? col.getValue(b) : b[sk];
        return defaultCompare(va, vb, dir);
      });
    }

    return d;
  });

  // ── Derived: total count ──
  const totalCount = computed(() => {
    if (serverMode.value && serverTotal.value !== null) return serverTotal.value;
    return filtered.value.length;
  });

  // ── Derived: total pages ──
  const totalPages = computed(() => Math.ceil(totalCount.value / perPage.value) || 1);

  // ── Derived: paged rows ──
  const rows = computed(() => {
    if (serverMode.value && serverTotal.value !== null) return filtered.value;
    const start = (page.value - 1) * perPage.value;
    return filtered.value.slice(start, start + perPage.value);
  });

  // ── Derived: visible columns ──
  const visibleColumns = computed(() => columns.value.filter(c => c.visible !== false));

  // Grid column template: checkbox(44px) + columns(auto or width) + filler
  const gridCols = computed(() => {
    const vc = visibleColumns.value;
    const cols = vc.map(c => c.width ? `${c.width}px` : 'minmax(100px, 1fr)');
    return `44px ${cols.join(' ')} 1fr`;
  });

  // Set grid template as CSS variable
  fixedEffect([gridCols], () => {
    _$el[0]?.style.setProperty('--dt-grid', gridCols.value);
  });

  // ── Delegated events ──

  const _parseId = (s: string) => isNaN(Number(s)) ? s : Number(s);

  _$el.on('click', 'th.sortable, [data-col].sortable', function () {
    const key = $(this).attr('data-col');
    if (key) setSort(key);
  });

  _$el.on('change', '[data-check-all]', function () {
    selectAll((this as HTMLInputElement).checked);
  });

  _$el.on('change', '[data-check-row]', function (e) {
    e.stopPropagation();
    const id = $(this).attr('data-check-row');
    if (id) toggleSelect(_parseId(id));
  });

  _$el.on('click', 'tr[data-rid]', function (e) {
    const $t = $(e.target as HTMLElement);
    if ($t.is('input,select,.dt-ce') || $t.closest('td.editing').length) return;
    const id = $(this).attr('data-rid');
    if (id) toggleSelect(_parseId(id));
  });

  _$el.on('dblclick', 'td.editable, [data-col].editable', function (e) {
    e.stopPropagation();
    const rid = $(this).attr('data-row') || $(this).closest('tr').attr('data-rid');
    const col = $(this).attr('data-col');
    if (rid && col) startEdit(_parseId(rid), col);
  });

  _$el.on('keydown', '.dt-ce', function (e) {
    const key = (e as any).key;
    if (key === 'Enter' || key === 'Tab') {
      e.preventDefault();
      const $td = $(this).closest('td');
      const rid = _parseId($td.attr('data-row')!);
      const ck = $td.attr('data-col')!;
      const col = columns.peek().find(c => c.key === ck);
      commitEdit(rid, ck, col?.editorType === 'number' ? Number($(this).val()) : $(this).val());
    } else if (key === 'Escape') { cancelEdit(); }
  });

  _$el.on('change', 'select.dt-ce', function () {
    const $td = $(this).closest('td');
    commitEdit(_parseId($td.attr('data-row')!), $td.attr('data-col')!, $(this).val());
  });

  _$el.on('input change', '[data-batch-key]', function () {
    const key = $(this).attr('data-batch-key')!;
    const val = $(this).val();
    if (val === '' || val === null) {
      const c = { ...batchChanges.peek() }; delete c[key]; batchChanges.value = c;
    } else { setBatchChange(key, val); }
  });

  // ── Column resize (rAF-based, signal commit on mouseup) ──

  let _resizing: { key: string; startX: number; startW: number; currentW: number } | null = null;
  let _resizeRaf = 0;

  function startResize(key: string, e: any) {
    if (e?.preventDefault) e.preventDefault();
    if (e?.stopPropagation) e.stopPropagation();
    const clientX = e?.clientX ?? e?.originalEvent?.clientX ?? 0;
    const $th = _$el.find(`[data-col="${key}"]`);
    const startW = $th.outerWidth() || 100;
    _resizing = { key, startX: clientX, startW, currentW: startW };
    $(document).on('mousemove.dt-resize', _onResizeMove as any);
    $(document).on('mouseup.dt-resize', _onResizeEnd as any);
    _$el.css('user-select', 'none');
  }

  function _onResizeMove(e: any) {
    if (!_resizing) return;
    _resizing.currentW = Math.max(50, _resizing.startW + (e.clientX - _resizing.startX));
    if (!_resizeRaf) {
      _resizeRaf = requestAnimationFrame(() => {
        _resizeRaf = 0;
        if (!_resizing) return;
        const vc = visibleColumns.peek();
        const cols = vc.map(c =>
          c.key === _resizing!.key ? `${_resizing!.currentW}px` : (c.width ? `${c.width}px` : 'minmax(100px, 1fr)')
        );
        _$el[0]?.style.setProperty('--dt-grid', `44px ${cols.join(' ')} 1fr`);
      });
    }
  }

  function _onResizeEnd() {
    if (_resizing) {
      columns.value = columns.value.map(c =>
        c.key === _resizing!.key ? { ...c, width: _resizing!.currentW } : c
      );
      _resizing = null;
    }
    _$el.css('user-select', '');
    $(document).off('.dt-resize');
    if (_resizeRaf) { cancelAnimationFrame(_resizeRaf); _resizeRaf = 0; }
  }

  // ── Derived: page info text ──
  const pageInfo = computed(() => {
    const total = totalCount.value;
    if (total === 0) return '0 items';
    const start = (page.value - 1) * perPage.value + 1;
    const end = Math.min(page.value * perPage.value, total);
    return `${start}–${end} of ${total}`;
  });

  // ── Derived: grouped rows ──
  const groupedRows = computed(() => {
    const gk = groupBy.value;
    if (!gk) return null;
    const groups = new Map<string, RowData[]>();
    for (const row of rows.value) {
      const v = String(row[gk] ?? '');
      if (!groups.has(v)) groups.set(v, []);
      groups.get(v)!.push(row);
    }
    return groups;
  });

  // ── Value resolution (dirty-aware) ──
  function getValue(row: RowData, key: string): any {
    const d = dirtyData.value.get(row.id);
    if (d && key in d) return d[key];
    const col = columns.value.find(c => c.key === key);
    if (col?.getValue) return col.getValue(row);
    return row[key];
  }

  function isDirty(rowId: string | number, key: string): boolean {
    const d = dirtyData.value.get(rowId);
    return !!d && key in d;
  }

  function isSelected(rowId: string | number): boolean {
    return selectedIds.value.has(rowId);
  }

  function isEditing(rowId: string | number, colKey: string): boolean {
    return editingRowId.value === rowId && editingColKey.value === colKey;
  }

  function isFocused(rowId: string | number, colKey: string): boolean {
    return focusRowId.value === rowId && focusColKey.value === colKey;
  }

  // ── Actions ──

  function setSort(key: string) {
    if (sortKey.value === key) {
      sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey.value = key;
      sortDir.value = 'asc';
    }
  }

  function setPage(p: number) {
    page.value = Math.max(1, Math.min(p, totalPages.value));
  }

  function setSearch(q: string) {
    search.value = q;
    page.value = 1;
  }

  function toggleSelect(id: string | number) {
    const s = new Set(selectedIds.value);
    s.has(id) ? s.delete(id) : s.add(id);
    selectedIds.value = s;
  }

  function selectAll(selected: boolean) {
    if (selected) {
      const s = new Set(selectedIds.value);
      rows.value.forEach(r => s.add(r.id));
      selectedIds.value = s;
    } else {
      const s = new Set(selectedIds.value);
      rows.value.forEach(r => s.delete(r.id));
      selectedIds.value = s;
    }
  }

  function clearSelection() {
    selectedIds.value = new Set();
  }

  function startEdit(rowId: string | number, colKey: string) {
    editingRowId.value = rowId;
    editingColKey.value = colKey;
    focusRowId.value = rowId;
    focusColKey.value = colKey;
  }

  function commitEdit(rowId: string | number, colKey: string, value: any) {
    const newDirty = new Map(dirtyData.value);
    if (!newDirty.has(rowId)) newDirty.set(rowId, {});
    // Check if same as original
    const row = data.value.find(r => r.id === rowId);
    const origVal = row ? row[colKey] : undefined;
    if (String(origVal) === String(value)) {
      const d = newDirty.get(rowId)!;
      delete d[colKey];
      if (Object.keys(d).length === 0) newDirty.delete(rowId);
    } else {
      newDirty.get(rowId)![colKey] = value;
    }
    dirtyData.value = newDirty;
    editingRowId.value = null;
    editingColKey.value = null;
  }

  function cancelEdit() {
    editingRowId.value = null;
    editingColKey.value = null;
  }

  function saveAll(): number {
    const dirty = dirtyData.value;
    let count = 0;
    const newData = data.value.map(row => {
      const changes = dirty.get(row.id);
      if (!changes) return row;
      count += Object.keys(changes).length;
      return { ...row, ...changes };
    });
    batch(() => {
      data.value = newData;
      dirtyData.value = new Map();
    });
    return count;
  }

  function discardAll(): number {
    const count = dirtyCount.value;
    dirtyData.value = new Map();
    return count;
  }

  function toggleColumnVisible(key: string) {
    columns.value = columns.value.map(c =>
      c.key === key ? { ...c, visible: !(c.visible ?? true) } : c
    );
  }

  function setGroupBy(key: string | null) {
    groupBy.value = key;
    collapsedGroups.value = new Set();
    page.value = 1;
  }

  function toggleGroupCollapse(groupValue: string) {
    const s = new Set(collapsedGroups.value);
    s.has(groupValue) ? s.delete(groupValue) : s.add(groupValue);
    collapsedGroups.value = s;
  }

  function isGroupCollapsed(groupValue: string): boolean {
    return collapsedGroups.value.has(groupValue);
  }

  // Keyboard navigation
  function moveFocus(direction: 'up' | 'down' | 'left' | 'right') {
    const vc = visibleColumns.value;
    const r = rows.value;
    if (!vc.length || !r.length) return;

    if (!focusRowId.value) {
      focusRowId.value = r[0].id;
      focusColKey.value = vc[0].key;
      return;
    }

    const rowIds = r.map(x => x.id);
    const colKeys = vc.map(x => x.key);
    let ri = rowIds.indexOf(focusRowId.value);
    let ci = colKeys.indexOf(focusColKey.value ?? '');
    if (ri < 0) ri = 0;
    if (ci < 0) ci = 0;

    switch (direction) {
      case 'up': ri = Math.max(0, ri - 1); break;
      case 'down': ri = Math.min(rowIds.length - 1, ri + 1); break;
      case 'left': ci = Math.max(0, ci - 1); break;
      case 'right': ci = Math.min(colKeys.length - 1, ci + 1); break;
    }

    batch(() => {
      focusRowId.value = rowIds[ri];
      focusColKey.value = colKeys[ci];
    });
  }

  // Server-side support
  function setServerData(newData: RowData[], total: number) {
    batch(() => {
      data.value = newData;
      serverTotal.value = total;
      serverMode.value = true;
    });
  }

  function setData(newData: RowData[]) {
    batch(() => {
      data.value = newData;
      dirtyData.value = new Map();
      selectedIds.value = new Set();
      editingRowId.value = null;
      editingColKey.value = null;
    });
  }

  function addRow(row: RowData) {
    data.value = [row, ...data.value];
  }

  function removeRow(id: string | number) {
    data.value = data.value.filter(r => r.id !== id);
    const s = new Set(selectedIds.value);
    s.delete(id);
    selectedIds.value = s;
    const d = new Map(dirtyData.value);
    d.delete(id);
    dirtyData.value = d;
  }

  return {
    // State (signals — readable in directives)
    columns,
    data,
    rows,
    filtered,
    visibleColumns,
    gridCols,
    page,
    perPage,
    totalPages,
    totalCount,
    pageInfo,
    sortKey,
    sortDir,
    search,
    groupBy,
    groupedRows,
    collapsedGroups,
    density,
    loading,
    selectedIds,
    selectedCount,
    editingRowId,
    editingColKey,
    dirtyData,
    dirtyCount,
    focusRowId,
    focusColKey,
    serverMode,
    batchOpen,
    batchChanges,
    batchChangeCount,
    editableColumns,

    // Methods (callable from directives)
    getValue,
    isDirty,
    isSelected,
    isEditing,
    isFocused,
    isGroupCollapsed,
    setSort,
    setPage,
    setSearch,
    toggleSelect,
    selectAll,
    clearSelection,
    startEdit,
    commitEdit,
    cancelEdit,
    saveAll,
    discardAll,
    toggleColumnVisible,
    setGroupBy,
    toggleGroupCollapse,
    moveFocus,
    setServerData,
    setData,
    addRow,
    removeRow,
    openBatch,
    closeBatch,
    setBatchChange,
    applyBatch,
    isBatchMixed,
    getBatchCommonValue,
    startResize,

    // Convenience for expressions
    nextPage() { setPage(page.value + 1); },
    prevPage() { setPage(page.value - 1); },
    firstPage() { setPage(1); },
    lastPage() { setPage(totalPages.value); },
  };
});

// ─────────────────────────────────────────────
// Default template — auto-renders when element is empty
// Users override any data-slot to customize that part
// ─────────────────────────────────────────────

jqc.template('datatable', html`
  <!-- Toolbar -->
  <div data-slot="toolbar" class="dt-toolbar">
    <div class="dt-search-box">
      <svg class="dt-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input type="text" placeholder="Search..." data-val.debounce.300="search" />
    </div>
    <div class="dt-toolbar-spacer"></div>
    <span class="dt-pginfo" data-text="totalCount + ' items'"></span>
  </div>

  <!-- Dirty bar (data-show, not data-if — prevents layout shift) -->
  <div data-slot="dirty-bar" class="dt-dirty-bar" data-show="dirtyCount > 0">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
    <span><span class="dt-dc" data-text="dirtyCount"></span> unsaved changes</span>
    <div class="dt-da">
      <button class="dt-bdc" data-on:click="discardAll()">Discard</button>
      <button class="dt-bsv" data-on:click="saveAll()">Save</button>
    </div>
  </div>

  <!-- Selection bar (data-show — prevents layout shift) -->
  <div data-slot="selection-bar" class="dt-sel-bar" data-show="selectedCount > 0">
    <strong data-text="selectedCount"></strong> selected
    <button class="dt-clr-sel" data-on:click="clearSelection()">Clear</button>
    <button class="dt-batch-btn" data-on:click="openBatch()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      Batch Edit
    </button>
  </div>

  <!-- Table — element-level data-for (no <template> inside <tr>) -->
  <div class="dt-tw">
    <table>
      <thead data-slot="thead">
        <tr>
          <th class="dt-cc"><input type="checkbox" data-on:change="selectAll($event.target.checked)" /></th>
          <th data-for="col in visibleColumns" data-key="col.key"
              data-attr:data-col="col.key"
              data-on:click="col.sortable !== false ? setSort(col.key) : null"
              data-class:sortable="col.sortable !== false"
              data-class:sorted="sortKey === col.key">
            <span data-text="col.label"></span>
            <div class="dt-rh" data-on:mousedown="startResize(col.key, $event)"></div>
          </th>
        </tr>
      </thead>
      <tbody data-slot="tbody">
        <tr data-for="row in rows" data-key="row.id"
            data-attr:data-rid="row.id"
            data-class:selected="isSelected(row.id)"
            data-on:click="toggleSelect(row.id)">
          <td class="dt-cc">
            <input type="checkbox" data-attr:checked="isSelected(row.id)"
                   data-on:click.stop="toggleSelect(row.id)" />
          </td>
          <td data-for="col in visibleColumns" data-key="col.key"
              data-text="getValue(row, col.key)"
              data-attr:data-row="row.id"
              data-attr:data-col="col.key"
              data-class:editable="col.editable"
              data-class:dirty="isDirty(row.id, col.key)"
              data-on:dblclick="col.editable ? startEdit(row.id, col.key) : null">
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <!-- Empty state -->
  <div class="dt-empty" data-show="rows.length === 0 && !loading">No data</div>

  <!-- Pagination -->
  <div data-slot="footer" class="dt-footer">
    <div class="dt-pp">
      Show
      <select data-on:change="perPage = Number($event.target.value); setPage(1)">
        <option value="10">10</option>
        <option value="25">25</option>
        <option value="50">50</option>
        <option value="100">100</option>
      </select>
      per page
    </div>
    <div class="dt-pginfo" data-text="pageInfo"></div>
    <div class="dt-pag">
      <button data-on:click="firstPage()" data-attr:disabled="page <= 1">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m15 18-6-6 6-6"/></svg>
      </button>
      <span data-text="page"></span>
      <button data-on:click="nextPage()" data-attr:disabled="page >= totalPages">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m9 18 6-6-6-6"/></svg>
      </button>
    </div>
  </div>

  <!-- Batch edit panel (slide-in overlay) -->
  <div class="dt-batch-overlay" data-show="batchOpen" data-on:click.self="closeBatch()"></div>
  <div data-slot="batch-panel" class="dt-batch-panel" data-class:open="batchOpen">
    <div class="dt-bp-head">
      <div>
        <div class="dt-bp-title" data-text="'Batch Edit — ' + selectedCount + ' rows'"></div>
        <div class="dt-bp-sub">Edit fields below. Only changed fields will be applied.</div>
      </div>
      <button class="dt-bp-close" data-on:click="closeBatch()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>
    <div class="dt-bp-body">
      <div data-for="col in editableColumns" data-key="col.key" class="dt-bp-field">
        <label class="dt-bp-field-label" data-text="col.label"></label>
        <input class="dt-bp-input" type="text"
               data-attr:placeholder="col.label"
               data-attr:data-batch-key="col.key" />
      </div>
    </div>
    <div class="dt-bp-foot">
      <span class="dt-bp-foot-info" data-text="batchChangeCount + ' fields changed'"></span>
      <div class="dt-bp-foot-actions">
        <button class="dt-bp-cancel" data-on:click="closeBatch()">Cancel</button>
        <button class="dt-bp-apply" data-on:click="applyBatch()"
                data-attr:disabled="batchChangeCount === 0"
                data-text="'Apply to ' + selectedCount + ' rows'"></button>
      </div>
    </div>
  </div>
`);
