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

import { signal, computed, effect, batch } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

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
  effect(() => {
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
  effect(() => {
    _$el[0]?.style.setProperty('--dt-grid', gridCols.value);
  });

  // ── Table rendering (imperative — HTML forbids <template> in <tr>) ──

  const _parseId = (s: string) => isNaN(Number(s)) ? s : Number(s);

  // Effect 1: Header — only re-renders on column/sort changes
  effect(() => {
    const $thead = _$el.find('[data-ref="thead"]');
    if (!$thead.length) return;
    const vc = visibleColumns.value;
    const sk = sortKey.value;
    const sd = sortDir.value;
    const ths = vc.map(c => {
      const sorted = sk === c.key;
      const cls = [c.sortable !== false ? 'sortable' : '', sorted ? 'sorted' : ''].filter(Boolean).join(' ');
      const arrow = sorted ? `<span class="dt-si${sd === 'desc' ? ' desc' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m18 15-6-6-6 6"/></svg></span>` : '';
      return `<th class="${cls}" data-col="${c.key}"><span>${c.label}</span>${arrow}<div class="dt-rh" data-resize="${c.key}"></div></th>`;
    }).join('');
    $thead.html(`<th class="dt-cc"><input type="checkbox" data-check-all /></th>${ths}`);
  });

  // Effect 2: Body — only re-renders on data/page/filter/sort changes (NOT selection/dirty)
  effect(() => {
    const $tbody = _$el.find('[data-ref="tbody"]');
    if (!$tbody.length) return;
    const vc = visibleColumns.value;
    const r = rows.value;

    if (r.length === 0) {
      $tbody.html('<tr><td class="dt-empty" style="grid-column:1/-1">No data</td></tr>');
      return;
    }

    const rowsHtml = r.map(row => {
      const tds = vc.map(c => {
        const v = getValue(row, c.key);
        const cls = c.editable ? 'editable' : '';
        return `<td class="${cls}" data-row="${row.id}" data-col="${c.key}">${v ?? ''}</td>`;
      }).join('');
      return `<tr data-rid="${row.id}"><td class="dt-cc"><input type="checkbox" data-check-row="${row.id}" /></td>${tds}</tr>`;
    }).join('');
    $tbody.html(rowsHtml);

    // Apply current visual state after render
    _applySelectionClasses();
    _applyDirtyClasses();
  });

  // Effect 3: Selection visual state — toggles CSS classes without re-rendering
  function _applySelectionClasses() {
    const sel = selectedIds.peek();
    _$el.find('tbody tr[data-rid]').each(function () {
      const id = _parseId($(this).attr('data-rid')!);
      const isS = sel.has(id);
      $(this).toggleClass('selected', isS);
      $(this).find('[data-check-row]').prop('checked', isS);
    });
  }

  effect(() => {
    selectedIds.value; // track
    _applySelectionClasses();
  });

  // Effect 4: Dirty visual state — toggles CSS classes without re-rendering
  function _applyDirtyClasses() {
    const dirty = dirtyData.peek();
    _$el.find('tbody td[data-row]').each(function () {
      const rid = _parseId($(this).attr('data-row')!);
      const col = $(this).attr('data-col')!;
      const d = dirty.get(rid);
      const isDirty = !!d && col in d;
      $(this).toggleClass('dirty', isDirty);
      // Update cell text if dirty
      if (isDirty) {
        $(this).text(d![col] ?? '');
      }
    });
  }

  effect(() => {
    dirtyData.value; // track
    _applyDirtyClasses();
  });

  // ── Inline editing ──

  effect(() => {
    const rid = editingRowId.value;
    const ck = editingColKey.value;
    // Remove any existing editor
    _$el.find('td.editing').each(function () {
      $(this).removeClass('editing').find('.dt-ce').remove();
      // Restore text
      const r = _parseId($(this).attr('data-row')!);
      const c = $(this).attr('data-col')!;
      $(this).text(getValue(data.value.find(row => row.id === r)!, c));
    });

    if (rid == null || !ck) return;

    const $td = _$el.find(`td[data-row="${rid}"][data-col="${ck}"]`);
    if (!$td.length) return;

    const col = columns.value.find(c => c.key === ck);
    if (!col?.editable) return;

    const currentVal = getValue(data.value.find(r => r.id === rid)!, ck);
    $td.addClass('editing').text('');

    if (col.editorType === 'select' && col.options?.length) {
      const opts = col.options.map(o => {
        const val = typeof o === 'string' ? o : o.value;
        const label = typeof o === 'string' ? o : o.label;
        const sel = String(val) === String(currentVal) ? ' selected' : '';
        return `<option value="${val}"${sel}>${label}</option>`;
      }).join('');
      $td.html(`<select class="dt-ce">${opts}</select>`);
    } else {
      const type = col.editorType === 'number' ? 'number' : 'text';
      $td.html(`<input class="dt-ce" type="${type}" value="${currentVal ?? ''}" />`);
    }

    const $ed = $td.find('.dt-ce');
    $ed.trigger('focus');
    if ($ed.is('input')) ($ed[0] as HTMLInputElement).select();
  });

  // ── Delegated events (survive re-renders) ──

  // Sort
  _$el.on('click', 'th.sortable', function () {
    const key = $(this).attr('data-col');
    if (key) setSort(key);
  });

  // Select all
  _$el.on('change', '[data-check-all]', function () {
    selectAll((this as HTMLInputElement).checked);
  });

  // Select row via checkbox
  _$el.on('change', '[data-check-row]', function (e) {
    e.stopPropagation();
    const id = $(this).attr('data-check-row');
    if (id) toggleSelect(_parseId(id));
  });

  // Select row via row click (but not on checkbox or editable cell)
  _$el.on('click', 'tbody tr[data-rid]', function (e) {
    const $target = $(e.target as HTMLElement);
    // Don't select when clicking checkbox, editor, or editable cell
    if ($target.is('input,select,.dt-ce') || $target.closest('td.editing').length) return;
    const id = $(this).attr('data-rid');
    if (id) toggleSelect(_parseId(id));
  });

  // Double-click to edit
  _$el.on('dblclick', 'td.editable', function (e) {
    e.stopPropagation();
    const rid = $(this).attr('data-row');
    const col = $(this).attr('data-col');
    if (rid && col) startEdit(_parseId(rid), col);
  });

  // Editor commit/cancel
  _$el.on('keydown', '.dt-ce', function (e) {
    const key = (e as any).key;
    if (key === 'Enter' || key === 'Tab') {
      e.preventDefault();
      const $td = $(this).closest('td');
      const rid = _parseId($td.attr('data-row')!);
      const ck = $td.attr('data-col')!;
      const col = columns.peek().find(c => c.key === ck);
      const val = col?.editorType === 'number' ? Number($(this).val()) : $(this).val();
      commitEdit(rid, ck, val);
    } else if (key === 'Escape') {
      cancelEdit();
    }
  });

  _$el.on('change', 'select.dt-ce', function () {
    const $td = $(this).closest('td');
    const rid = _parseId($td.attr('data-row')!);
    const ck = $td.attr('data-col')!;
    commitEdit(rid, ck, $(this).val());
  });

  // ── Batch panel fields (rendered imperatively) ──

  effect(() => {
    const isOpen = batchOpen.value;
    const $fields = _$el.find('[data-ref="batch-fields"]');
    if (!$fields.length || !isOpen) return;

    const ec = editableColumns.value;
    const fieldsHtml = ec.map(c => {
      const mixed = isBatchMixed(c.key);
      const commonVal = getBatchCommonValue(c.key);
      const mixedBadge = mixed ? '<span class="dt-bp-field-mixed">Mixed values</span>' : `<span class="dt-bp-field-same">${commonVal}</span>`;

      let input: string;
      if (c.editorType === 'select' && c.options?.length) {
        const opts = c.options.map(o => {
          const val = typeof o === 'string' ? o : (o as any).value;
          const label = typeof o === 'string' ? o : (o as any).label;
          return `<option value="${val}">${label}</option>`;
        }).join('');
        input = `<select class="dt-bp-input" data-batch-key="${c.key}"><option value="">— No change —</option>${opts}</select>`;
      } else {
        const type = c.editorType === 'number' ? 'number' : 'text';
        input = `<input class="dt-bp-input" type="${type}" placeholder="${mixed ? '(mixed)' : commonVal}" data-batch-key="${c.key}" />`;
      }

      return `<div class="dt-bp-field"><div class="dt-bp-field-head"><span class="dt-bp-field-label">${c.label}</span>${mixedBadge}</div>${input}</div>`;
    }).join('');

    $fields.html(fieldsHtml);
  });

  // Batch field input handlers
  _$el.on('input change', '[data-batch-key]', function () {
    const key = $(this).attr('data-batch-key')!;
    const val = $(this).val();
    if (val === '' || val === null) {
      // Remove change
      const c = { ...batchChanges.peek() };
      delete c[key];
      batchChanges.value = c;
    } else {
      setBatchChange(key, val);
    }
    $(this).toggleClass('changed', val !== '' && val !== null);
  });

  // ── Column resize ──

  // ── Column resize (direct DOM during drag, signal commit on mouseup) ──

  let _resizing: { key: string; startX: number; startW: number; currentW: number } | null = null;
  let _resizeRaf = 0;

  _$el.on('mousedown', '.dt-rh', function (e) {
    e.preventDefault();
    e.stopPropagation();
    const key = $(this).attr('data-resize')!;
    const $th = $(this).closest('th');
    const startW = $th.outerWidth()!;
    _resizing = { key, startX: (e as any).clientX, startW, currentW: startW };
    $(document).on('mousemove.dt-resize', onResizeMove);
    $(document).on('mouseup.dt-resize', onResizeEnd);
    $(this).addClass('active');
    _$el.css('user-select', 'none');
  });

  function onResizeMove(e: JQuery.Event) {
    if (!_resizing) return;
    const diff = (e as any).clientX - _resizing.startX;
    _resizing.currentW = Math.max(50, _resizing.startW + diff);

    // Update CSS variable directly (no signal, no effects, no re-render)
    if (!_resizeRaf) {
      _resizeRaf = requestAnimationFrame(() => {
        _resizeRaf = 0;
        if (!_resizing) return;
        const vc = visibleColumns.peek(); // peek — no tracking
        const cols = vc.map(c => {
          if (c.key === _resizing!.key) return `${_resizing!.currentW}px`;
          return c.width ? `${c.width}px` : 'minmax(100px, 1fr)';
        });
        _$el[0]?.style.setProperty('--dt-grid', `44px ${cols.join(' ')} 1fr`);
      });
    }
  }

  function onResizeEnd() {
    if (_resizing) {
      // Commit final width to signal (triggers one re-render)
      const key = _resizing.key;
      const w = _resizing.currentW;
      columns.value = columns.value.map(c =>
        c.key === key ? { ...c, width: w } : c
      );
      _$el.find(`.dt-rh[data-resize="${key}"]`).removeClass('active');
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

  <!-- Table — header + body rendered imperatively (HTML forbids <template> in <tr>) -->
  <div class="dt-tw">
    <table>
      <thead data-slot="thead"><tr data-ref="thead"></tr></thead>
      <tbody data-slot="tbody" data-ref="tbody"></tbody>
    </table>
  </div>

  <!-- Loading overlay -->
  <template data-if="loading">
    <div data-slot="loading" class="dt-empty">Loading...</div>
  </template>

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
    <div class="dt-bp-body" data-ref="batch-fields"></div>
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
