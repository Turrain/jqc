import type { FilterOutput } from '../filterBuilder/filterBuilder';
import { RowData, ColumnDef, SortDir, EditingCell, TableEvent, EditorOption, FocusedCell } from './types';
import { EventBus } from './EventBus';

export class DataStore {
    private data: RowData[];
    private _dirtyData: Map<string | number, Record<string, any>> = new Map();
    private _selectedIds: Set<string | number> = new Set();
    private _editingCell: EditingCell | null = null;
    private _focusedCell: FocusedCell | null = null;
    private _sortKey: string | null = null;
    private _sortDir: SortDir = 'asc';
    private _searchQuery: string = '';
    private _page: number = 1;
    private _perPage: number = 25;
    private _groupBy: string | null = null;
    private _collapsedGroups: Set<string> = new Set();
    private _tempIdCounter: number = 0;
    private _serverMode: boolean = false;
    private _totalOverride: number | null = null;
    private _filter: FilterOutput | null = null;
    private _filterFn: ((item: any, filter: FilterOutput | null) => boolean) | null = null;
    private bus: EventBus;
    private columns: ColumnDef[];

    constructor(data: RowData[], columns: ColumnDef[], bus: EventBus, perPage: number = 25) {
        this.data = data;
        this.columns = columns;
        this.bus = bus;
        this._perPage = perPage;
    }

    // ─── Getters ───

    get rawData(): RowData[] { return this.data; }
    get sortKey(): string | null { return this._sortKey; }
    get sortDir(): SortDir { return this._sortDir; }
    get searchQuery(): string { return this._searchQuery; }
    get page(): number { return this._page; }
    get perPage(): number { return this._perPage; }
    get selectedIds(): Set<string | number> { return this._selectedIds; }
    get dirtyData(): Map<string | number, Record<string, any>> { return this._dirtyData; }
    get editingCell(): EditingCell | null { return this._editingCell; }
    get focusedCell(): FocusedCell | null { return this._focusedCell; }
    get groupBy(): string | null { return this._groupBy; }
    get collapsedGroups(): Set<string> { return this._collapsedGroups; }
    get serverMode(): boolean { return this._serverMode; }

    setServerMode(on: boolean): void { this._serverMode = on; }

    // ─── Value resolution (dirty-aware) ───

    getValue(row: RowData, key: string): any {
        const d = this._dirtyData.get(row.id);
        if (d && d.hasOwnProperty(key)) return d[key];
        const col = this.columns.find(c => c.key === key);
        if (col?.getValue) return col.getValue(row);
        return row[key];
    }

    getDisplayValue(row: RowData, key: string): string {
        const col = this.columns.find(c => c.key === key);
        const d = this._dirtyData.get(row.id);
        if (d && d.hasOwnProperty(key) && col?.options?.length) {
            const val = d[key];
            const opt = (col.options as any[]).find((o: any) =>
                typeof o === 'string' ? o === val : o.value === val
            );
            if (opt) return typeof opt === 'string' ? opt : (opt as EditorOption).label;
            return String(val);
        }
        if (col?.getDisplayValue) return col.getDisplayValue(row);
        return String(this.getValue(row, key));
    }

    isDirty(rowId: string | number, key: string): boolean {
        const d = this._dirtyData.get(rowId);
        return !!d && d.hasOwnProperty(key);
    }

    setDirty(rowId: string | number, key: string, value: any): void {
        if (!this._dirtyData.has(rowId)) this._dirtyData.set(rowId, {});
        const original = this.data.find(r => r.id === rowId);
        const origVal = (() => {
            const col = this.columns.find(c => c.key === key);
            if (col?.getValue && original) return col.getValue(original);
            return original?.[key];
        })();
        if (original && String(origVal) === String(value)) {
            delete this._dirtyData.get(rowId)![key];
            if (Object.keys(this._dirtyData.get(rowId)!).length === 0) {
                this._dirtyData.delete(rowId);
            }
        } else {
            this._dirtyData.get(rowId)![key] = value;
        }
        this.bus.emit(TableEvent.DirtyChange);
    }

    getDirtyCount(): number {
        let c = 0;
        this._dirtyData.forEach(obj => c += Object.keys(obj).length);
        return c;
    }

    saveAll(): number {
        const count = this.getDirtyCount();
        this._dirtyData.forEach((changes, rowId) => {
            const row = this.data.find(r => r.id === rowId);
            if (!row) return;
            Object.entries(changes).forEach(([k, v]) => { row[k] = v; });
        });
        this._dirtyData.clear();
        this.bus.emit(TableEvent.DirtyChange);
        return count;
    }

    discardAll(): number {
        const count = this.getDirtyCount();
        this._dirtyData.clear();
        this.bus.emit(TableEvent.DirtyChange);
        return count;
    }

    // ─── Data manipulation ───

    setData(data: RowData[]): void {
        this.data = data;
        this._dirtyData.clear();
        this._selectedIds.clear();
        this._editingCell = null;
    }

    setServerData(data: RowData[], total: number): void {
        this.data = data;
        this._totalOverride = total;
    }

    addRow(row: RowData): void {
        this.data.unshift(row);
    }

    removeRow(id: string | number): void {
        this.data = this.data.filter(r => r.id !== id);
        this._dirtyData.delete(id);
        this._selectedIds.delete(id);
    }

    updateRow(id: string | number, updatedRow: RowData): void {
        const idx = this.data.findIndex(r => r.id === id);
        if (idx >= 0) this.data[idx] = updatedRow;
    }

    // ─── Filter ───

    setFilterFn(fn: (item: any, filter: FilterOutput | null) => boolean): void {
        this._filterFn = fn;
    }

    setFilter(filter: FilterOutput | null): void {
        this._filter = filter;
        this._page = 1;
    }

    get filter(): FilterOutput | null { return this._filter; }

    private getFlatRow(row: RowData): Record<string, any> {
        const flat: Record<string, any> = { id: row.id };
        this.columns.forEach(c => { flat[c.key] = this.getValue(row, c.key); });
        return flat;
    }

    // ─── Filtering & sorting ───

    getFiltered(): RowData[] {
        // Server mode: data is already filtered/sorted by the server
        if (this._serverMode && this._totalOverride !== null) {
            return [...this.data];
        }
        let d = [...this.data];
        if (this._searchQuery) {
            const q = this._searchQuery.toLowerCase();
            d = d.filter(row =>
                this.columns.some(c =>
                    String(this.getValue(row, c.key)).toLowerCase().includes(q)
                )
            );
        }
        if (this._filter && this._filterFn) {
            d = d.filter(row => this._filterFn!(this.getFlatRow(row), this._filter));
        }
        if (this._sortKey) {
            const key = this._sortKey;
            const dir = this._sortDir;
            d.sort((a, b) => {
                let va = this.getValue(a, key);
                let vb = this.getValue(b, key);
                if (typeof va === 'number' && typeof vb === 'number') {
                    return dir === 'asc' ? va - vb : vb - va;
                }
                va = String(va).toLowerCase();
                vb = String(vb).toLowerCase();
                return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
            });
        }
        return d;
    }

    getPaged(filtered?: RowData[]): RowData[] {
        // Server mode: data is already paged
        if (this._serverMode && this._totalOverride !== null) {
            return filtered || this.data;
        }
        const f = filtered || this.getFiltered();
        const start = (this._page - 1) * this._perPage;
        return f.slice(start, start + this._perPage);
    }

    getTotalPages(filtered?: RowData[]): number {
        if (this._serverMode && this._totalOverride !== null) {
            return Math.ceil(this._totalOverride / this._perPage) || 1;
        }
        const f = filtered || this.getFiltered();
        return Math.ceil(f.length / this._perPage) || 1;
    }

    getTotalCount(filtered?: RowData[]): number {
        if (this._serverMode && this._totalOverride !== null) {
            return this._totalOverride;
        }
        return filtered ? filtered.length : this.getFiltered().length;
    }

    // ─── Mutations ───

    setSort(key: string): void {
        if (this._sortKey === key) {
            this._sortDir = this._sortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this._sortKey = key;
            this._sortDir = 'asc';
        }
        this.bus.emit(TableEvent.Sort);
    }

    setSearch(query: string): void {
        this._searchQuery = query;
        this._page = 1;
        this.bus.emit(TableEvent.Search);
    }

    setPage(p: number): void {
        this._page = p;
        this.bus.emit(TableEvent.PageChange);
    }

    setPerPage(pp: number): void {
        this._perPage = pp;
        this._page = 1;
        this.bus.emit(TableEvent.PageChange);
    }

    setGroupBy(key: string | null): void {
        this._groupBy = key;
        this._collapsedGroups.clear();
        this._page = 1;
        this.bus.emit(TableEvent.GroupChange);
    }

    toggleGroupCollapse(groupValue: string): void {
        if (this._collapsedGroups.has(groupValue)) {
            this._collapsedGroups.delete(groupValue);
        } else {
            this._collapsedGroups.add(groupValue);
        }
    }

    // ─── Selection ───

    toggleSelect(id: string | number, selected: boolean): void {
        selected ? this._selectedIds.add(id) : this._selectedIds.delete(id);
        this.bus.emit(TableEvent.SelectionChange);
    }

    toggleSelectAll(selected: boolean, pageRows?: RowData[]): void {
        const rows = pageRows || this.getPaged();
        rows.forEach(r => selected ? this._selectedIds.add(r.id) : this._selectedIds.delete(r.id));
        this.bus.emit(TableEvent.SelectionChange);
    }

    clearSelection(): void {
        this._selectedIds.clear();
        this.bus.emit(TableEvent.SelectionChange);
    }

    getSelectedRows(): RowData[] {
        return this.data.filter(r => this._selectedIds.has(r.id));
    }

    // ─── Focus (keyboard navigation) ───

    setFocus(rowId: string | number, colKey: string): void {
        this._focusedCell = { rowId, colKey };
    }

    clearFocus(): void {
        this._focusedCell = null;
    }

    /** Returns the rows actually visible on screen (respects grouping + collapsed) */
    getVisibleRows(): RowData[] {
        const paged = this.getPaged();
        if (!this._groupBy) return paged;

        const visible: RowData[] = [];
        const groups = new Map<string, RowData[]>();
        paged.forEach(row => {
            const gv = this.getDisplayValue(row, this._groupBy!);
            if (!groups.has(gv)) groups.set(gv, []);
            groups.get(gv)!.push(row);
        });
        groups.forEach((rows, gv) => {
            if (!this._collapsedGroups.has(gv)) {
                visible.push(...rows);
            }
        });
        return visible;
    }

    moveFocus(direction: 'up' | 'down' | 'left' | 'right'): void {
        const vc = this.columns.filter(c => c.visible);
        const rows = this.getVisibleRows();
        if (!vc.length || !rows.length) return;

        if (!this._focusedCell) {
            this._focusedCell = { rowId: rows[0].id, colKey: vc[0].key };
            return;
        }

        const rowIds = rows.map(r => r.id);
        const colKeys = vc.map(c => c.key);
        let ri = rowIds.indexOf(this._focusedCell.rowId);
        let ci = colKeys.indexOf(this._focusedCell.colKey);

        // If current focus is on a hidden row (collapsed group), reset
        if (ri < 0) ri = 0;
        if (ci < 0) ci = 0;

        switch (direction) {
            case 'up':    ri = Math.max(0, ri - 1); break;
            case 'down':  ri = Math.min(rowIds.length - 1, ri + 1); break;
            case 'left':  ci = Math.max(0, ci - 1); break;
            case 'right': ci = Math.min(colKeys.length - 1, ci + 1); break;
        }

        this._focusedCell = { rowId: rowIds[ri], colKey: colKeys[ci] };
    }

    // ─── Editing ───

    startEdit(rowId: string | number, colKey: string): void {
        this._editingCell = { rowId, colKey };
        this._focusedCell = { rowId, colKey };
        this.bus.emit(TableEvent.EditStart);
    }

    commitEdit(rowId: string | number, colKey: string, value: any): void {
        if (String(value).trim() === '') {
            this.cancelEdit();
            return;
        }
        this.setDirty(rowId, colKey, value);
        this._editingCell = null;
        this.bus.emit(TableEvent.EditCommit);
    }

    cancelEdit(): void {
        this._editingCell = null;
        this.bus.emit(TableEvent.EditCancel);
    }

    commitCurrentEdit($container: JQuery): void {
        if (!this._editingCell) return;
        const $td = $container.find('td.editing');
        const $ed = $td.find('.dt-ce');
        if (!$ed.length) return;
        const col = this.columns.find(c => c.key === this._editingCell!.colKey);
        const v = col?.editorType === 'number' ? Number($ed.val()) : $ed.val() as any;
        this.setDirty(this._editingCell.rowId, this._editingCell.colKey, v);
        this._editingCell = null;
    }

    // ─── Row creation ───

    createRow(overrides: Partial<RowData> = {}): RowData {
        const id = `__temp_${this._tempIdCounter++}`;
        const row: RowData = { id, ...overrides };
        this.columns.forEach(c => {
            if (c.editable && !(c.key in row)) {
                if ((c.editorType === 'select' || c.editorType === 'autocomplete') && c.options?.length) {
                    const first = c.options[0];
                    row[c.key] = typeof first === 'string' ? first : first.value;
                } else if (c.editorType === 'number') {
                    row[c.key] = 0;
                } else {
                    row[c.key] = '';
                }
            }
        });
        this.data.unshift(row);
        const dirty: Record<string, any> = {};
        this.columns.forEach(c => {
            if (c.editable) dirty[c.key] = row[c.key];
        });
        this._dirtyData.set(row.id, dirty);
        this.bus.emit(TableEvent.DirtyChange);
        this.bus.emit(TableEvent.RowCreate, row);
        return row;
    }

    // ─── Batch ───

    applyBatch(changes: Record<string, any>): number {
        const rows = this.getSelectedRows();
        let total = 0;
        rows.forEach(row => {
            Object.entries(changes).forEach(([k, v]) => {
                this.setDirty(row.id, k, v);
                total++;
            });
        });
        this.bus.emit(TableEvent.BatchApply, total, rows.length);
        return total;
    }

    // ─── Column management ───

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    resetState(): void {
        this._sortKey = null;
        this._sortDir = 'asc';
        this._groupBy = null;
        this._collapsedGroups.clear();
    }
}
