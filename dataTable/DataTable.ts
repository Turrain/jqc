import $ from 'jquery';
import { ColumnDef, RowData, TableEvent, TableOptions } from './types';
import { EventBus } from './EventBus';
import { DataStore } from './DataStore';
import { ToastManager } from './components/ToastManager';
import { Toolbar } from './components/Toolbar';
import { ColumnSettings } from './components/ColumnSettings';
import { HeaderMenu } from './components/HeaderMenu';
import { TableHeader } from './components/TableHeader';
import { TableBody } from './components/TableBody';
import { Pagination } from './components/Pagination';
import { BatchPanel } from './components/BatchPanel';
import { FilterBuilder, matchesFilter } from '../filterBuilder/filterBuilder';
const STORAGE_PREFIX = 'dt-state-';

export class DataTable {
    private $shell: JQuery;
    private columns: ColumnDef[];
    private bus: EventBus;
    private store: DataStore;
    private options: TableOptions;

    // Components
    private toastManager: ToastManager;
    private toolbar: Toolbar;
    private columnSettings: ColumnSettings;
    private headerMenu: HeaderMenu;
    private tableHeader: TableHeader;
    private tableBody: TableBody;
    private pagination: Pagination;
    private batchPanel: BatchPanel;

    // UI elements
    private $dirtyBar: JQuery;
    private $selBar: JQuery;
    private $table: JQuery;

    // Filter
    private filterBuilder: FilterBuilder | null = null;
    private $fbContainer: JQuery | null = null;

    // Server-side fetch
    private fetchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    private fetching = false;

    constructor(options: TableOptions) {
        this.options = options;
        const container = typeof options.container === 'string'
            ? document.querySelector(options.container)!
            : options.container;

        this.columns = options.columns.map(c => ({ ...c }));
        const defaultColumns = options.columns.map(c => ({ ...c }));

        this.bus = new EventBus();
        this.store = new DataStore(options.data || [], this.columns, this.bus, options.perPage || 25);

        if (options.onFetch) {
            this.store.setServerMode(true);
        }

        // Restore persisted state
        if (options.storageKey) {
            this.restoreState(options.storageKey);
        }

        // Shell — tabindex for keyboard focus
        this.$shell = $('<div class="dt-shell" tabindex="0"></div>').appendTo(container);

        // Toast
        this.toastManager = new ToastManager(this.bus);

        // Toolbar
        const renderBound = () => this.render();
        this.toolbar = new Toolbar(this.$shell, this.columns, this.store, this.bus,
            this.store.serverMode ? () => this.fetchAndRender() : renderBound,
            options);

        // Column settings
        this.columnSettings = new ColumnSettings(this.columns, this.bus, renderBound);

        // Dirty bar
        this.$dirtyBar = $(`
            <div class="dt-dirty-bar">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
                </svg>
                <span><span class="dt-dc">0</span> несохранённых изменений</span>
                <div class="dt-da">
                    <button class="dt-bdc">Отменить</button>
                    <button class="dt-bsv">Сохранить</button>
                </div>
            </div>
        `).appendTo(this.$shell);

        this.$dirtyBar.find('.dt-bsv').on('click', () => {
            if (this.options.onCellEdit || this.options.onRowAdd) {
                this.saveAllViaCallback();
            } else {
                const n = this.store.saveAll();
                this.render();
                this.bus.emit(TableEvent.Toast, { message: `Сохранено: <strong>${n}</strong>`, type: 'success' });
            }
        });
        this.$dirtyBar.find('.dt-bdc').on('click', () => {
            const tempIds = this.store.rawData
                .filter(r => typeof r.id === 'string' && (r.id as string).startsWith('__temp_'))
                .map(r => r.id);
            tempIds.forEach(id => this.store.removeRow(id));
            const n = this.store.discardAll();
            this.render();
            this.bus.emit(TableEvent.Toast, { message: `Отменено: ${n}`, type: 'warn' });
        });

        // Selection bar
        this.$selBar = $(`
            <div class="dt-sel-bar">
                <strong class="dt-sel-cnt">0</strong> выбрано
                <button class="dt-clr-sel">Снять</button>
                <button class="dt-batch-btn">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                    </svg>
                    Массовое изменение
                </button>
            </div>
        `).appendTo(this.$shell);

        this.$selBar.find('.dt-clr-sel').on('click', () => { this.store.clearSelection(); this.render(); });

        // Table wrapper + table
        const $wrap = $('<div class="dt-tw"></div>').appendTo(this.$shell);
        this.$table = $('<table></table>').appendTo($wrap);

        // Header menu
        this.headerMenu = new HeaderMenu(this.bus, this.store, this.columns, renderBound);

        // Table header — in server mode, sort triggers fetch
        const onSortRender = this.store.serverMode ? () => this.fetchAndRender() : renderBound;
        this.tableHeader = new TableHeader(
            this.$table, this.columns, this.store, this.bus,
            this.headerMenu, onSortRender, () => this.applyWidths()
        );
        this.tableHeader.setColumnSettings(this.columnSettings);

        // Table body
        this.tableBody = new TableBody(this.$table, this.columns, this.store, this.bus, renderBound, options);

        // Pagination — in server mode, page change triggers fetch
        this.pagination = new Pagination(this.$shell, this.store,
            this.store.serverMode ? () => this.fetchAndRender() : renderBound);

        // Batch panel
        this.batchPanel = new BatchPanel(this.columns, this.store, this.bus, renderBound);
        this.$selBar.find('.dt-batch-btn').on('click', () => this.batchPanel.open());

        // Column reset handler
        this.bus.on('columns:reset', () => {
            this.columns.length = 0;
            defaultColumns.forEach(c => this.columns.push({ ...c }));
            this.store.resetState();
            this.store.updateColumns(this.columns);
            this.columnSettings.updateColumns(this.columns);
            this.headerMenu.updateColumns(this.columns);
            this.toolbar.updateColumns(this.columns);
            this.tableHeader.updateColumns(this.columns);
            this.tableBody.updateColumns(this.columns);
            this.batchPanel.updateColumns(this.columns);
            if (options.storageKey) this.clearState(options.storageKey);
            this.render();
        });

        // Persist state on changes
        if (options.storageKey) {
            const save = () => this.persistState(options.storageKey!);
            this.bus.on(TableEvent.Sort, save);
            this.bus.on(TableEvent.ColumnReorder, save);
            this.bus.on(TableEvent.ColumnResize, save);
            this.bus.on(TableEvent.ColumnVisibility, save);
            this.bus.on(TableEvent.GroupChange, save);
        }

        // Auto-focus shell when clicking inside it (enables keyboard nav)
        this.$shell.on('mousedown', () => {
            setTimeout(() => {
                if (!this.$shell.find(':focus').is('input,select,textarea')) {
                    (this.$shell[0] as HTMLElement).focus({ preventScroll: true });
                }
            }, 0);
        });

        // ─── Keyboard shortcuts ───
        this.$shell.on('keydown', (e) => {
            const tag = (e.target as HTMLElement).tagName;
            const isInput = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';

            if (e.key === 'Escape') {
                if (this.batchPanel.isOpen()) { this.batchPanel.close(); return; }
                if (this.store.editingCell) {
                    this.store.commitCurrentEdit(this.$shell);
                    this.store.cancelEdit();
                    this.render();
                    return;
                }
                if (this.store.focusedCell) {
                    this.store.clearFocus();
                    this.render();
                    return;
                }
            }

            if ((e.ctrlKey || e.metaKey) && e.key === 's' && this.store.getDirtyCount() > 0) {
                e.preventDefault();
                this.$dirtyBar.find('.dt-bsv').trigger('click');
                return;
            }

            // Arrow key navigation (only when not typing in an input)
            if (!isInput && !this.store.editingCell) {
                const arrowMap: Record<string, 'up' | 'down' | 'left' | 'right'> = {
                    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right'
                };
                const dir = arrowMap[e.key];
                if (dir) {
                    e.preventDefault();
                    this.store.moveFocus(dir);
                    this.render();
                    this.scrollFocusedIntoView();
                    return;
                }

                // Enter on focused cell → start editing
                if (e.key === 'Enter' && this.store.focusedCell) {
                    const fc = this.store.focusedCell;
                    const col = this.columns.find(c => c.key === fc.colKey);
                    if (col?.editable) {
                        e.preventDefault();
                        this.store.startEdit(fc.rowId, fc.colKey);
                        this.render();
                    }
                    return;
                }
            }

            // Arrow keys while editing → commit and move focus
            if (this.store.editingCell && !e.ctrlKey && !e.metaKey) {
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    this.store.commitCurrentEdit(this.$shell);
                    this.store.cancelEdit();
                    this.store.moveFocus(e.key === 'ArrowUp' ? 'up' : 'down');
                    this.render();
                }
            }
        });

        // FilterBuilder (must be after all components are created — onChange fires immediately from persisted state)
        if (options.filterFields?.length && this.toolbar.$filter) {
            this.$fbContainer = $('<div style="display:none"></div>').appendTo('body');
            this.store.setFilterFn(matchesFilter);
            const onFilterChange = this.store.serverMode ? () => this.fetchAndRender() : renderBound;
            let ready = false;
            this.filterBuilder = new FilterBuilder({
                container: this.$fbContainer[0]!,
                fields: options.filterFields as any,
                storageKey: options.storageKey ? options.storageKey + '-filter' : undefined,
                onChange: (filter, activeCount) => {
                    this.store.setFilter(filter);
                    this.toolbar.updateFilterBadge(activeCount);
                    if (ready) onFilterChange();
                },
            });
            ready = true;
            this.toolbar.$filter.on('click', () => {
                this.filterBuilder!.showPopover(this.toolbar.$filter!);
            });
        }

        // Initial render / fetch
        if (this.store.serverMode) {
            this.fetchAndRender();
        } else {
            this.render();
        }
    }

    // ─── Server-side fetch ───

    private async fetchAndRender(): Promise<void> {
        if (!this.options.onFetch) return;
        if (this.fetching) return;
        this.fetching = true;
        this.setLoading(true);
        try {
            const result = await this.options.onFetch({
                page: this.store.page,
                perPage: this.store.perPage,
                sortKey: this.store.sortKey,
                sortDir: this.store.sortDir,
                search: this.store.searchQuery,
                filter: this.store.filter,
            });
            this.store.setServerData(result.data, result.total);
        } catch { /* keep existing data */ }
        this.fetching = false;
        this.setLoading(false);
        this.render();
    }

    private debouncedFetch(): void {
        if (this.fetchDebounceTimer) clearTimeout(this.fetchDebounceTimer);
        this.fetchDebounceTimer = setTimeout(() => this.fetchAndRender(), 300);
    }

    // ─── Render orchestrator ───

    render(): void {
        const filtered = this.store.getFiltered();
        this.tableHeader.render();
        this.tableBody.render(filtered);
        this.pagination.render(filtered);
        this.renderSelectionBar();
        this.renderDirtyBar();
        this.columnSettings.render();
        this.toolbar.updateCount(this.store.getTotalCount(filtered));
        this.applyWidths();
    }

    private renderSelectionBar(): void {
        const n = this.store.selectedIds.size;
        this.$selBar.find('.dt-sel-cnt').text(n);
        this.$selBar.toggleClass('vis', n > 0);
        this.tableHeader.updateSelectionCheckbox();
    }

    private renderDirtyBar(): void {
        const c = this.store.getDirtyCount();
        this.$dirtyBar.find('.dt-dc').text(c);
        this.$dirtyBar.toggleClass('vis', c > 0);
    }

    private scrollFocusedIntoView(): void {
        const $el = this.$shell.find('td.dt-focused');
        if ($el.length) $el[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    private applyWidths(): void {
        const vc = this.columns.filter(c => c.visible);
        const totalPx = vc.reduce((s, c) => s + c.width, 0) + 44 + 44;
        const cols = `44px ${vc.map(c => c.width + 'px').join(' ')} 44px 1fr`;
        this.$table.css('min-width', totalPx + 'px');
        this.$table.find('tr').css('grid-template-columns', cols);
    }

    private async saveAllViaCallback(): Promise<void> {
        const tempRows: { row: RowData; values: Record<string, any> }[] = [];
        const editEntries: { row: RowData; key: string; value: any; oldValue: any }[] = [];

        this.store.dirtyData.forEach((changes, rowId) => {
            const row = this.store.rawData.find(r => r.id === rowId);
            if (!row) return;
            if (typeof rowId === 'string' && rowId.startsWith('__temp_')) {
                tempRows.push({ row, values: { ...changes } });
            } else {
                Object.entries(changes).forEach(([k, v]) => {
                    editEntries.push({ row, key: k, value: v, oldValue: row[k] });
                });
            }
        });

        if (!tempRows.length && !editEntries.length) return;

        let saved = 0;

        for (const { row, values } of tempRows) {
            const firstTextCol = this.columns.find(c => c.editable && (c.editorType === 'text' || !c.editorType));
            const hasContent = firstTextCol ? String(values[firstTextCol.key] || '').trim() !== '' : true;

            if (!hasContent || !this.options.onRowAdd) {
                this.store.removeRow(row.id);
                continue;
            }
            try {
                const created = await this.options.onRowAdd(values);
                this.store.removeRow(row.id);
                if (created) {
                    this.store.addRow(created);
                    saved++;
                }
            } catch {
                this.store.removeRow(row.id);
            }
        }

        if (this.options.onCellEdit) {
            for (const e of editEntries) {
                try {
                    const ok = await this.options.onCellEdit(e.row, e.key, e.value, e.oldValue);
                    if (ok) saved++;
                } catch { /* skip */ }
            }
        }

        this.store.discardAll();
        if (this.store.serverMode) {
            await this.fetchAndRender();
        } else {
            this.render();
        }
        this.bus.emit(TableEvent.Toast, { message: `Сохранено: <strong>${saved}</strong>`, type: 'success' });
    }

    // ─── State persistence ───

    private persistState(key: string): void {
        const state = {
            columnOrder: this.columns.map(c => c.key),
            columnWidths: Object.fromEntries(this.columns.map(c => [c.key, c.width])),
            columnVisibility: Object.fromEntries(this.columns.map(c => [c.key, c.visible])),
            sortKey: this.store.sortKey,
            sortDir: this.store.sortDir,
            groupBy: this.store.groupBy,
        };
        try { localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(state)); } catch { /* ignore */ }
    }

    private restoreState(key: string): void {
        try {
            const raw = localStorage.getItem(STORAGE_PREFIX + key);
            if (!raw) return;
            const state = JSON.parse(raw);
            if (state.columnOrder) {
                const ordered: ColumnDef[] = [];
                for (const k of state.columnOrder) {
                    const col = this.columns.find(c => c.key === k);
                    if (col) ordered.push(col);
                }
                this.columns.forEach(c => { if (!ordered.includes(c)) ordered.push(c); });
                this.columns.length = 0;
                ordered.forEach(c => this.columns.push(c));
            }
            if (state.columnWidths) {
                this.columns.forEach(c => {
                    if (state.columnWidths[c.key] != null) c.width = state.columnWidths[c.key];
                });
            }
            if (state.columnVisibility) {
                this.columns.forEach(c => {
                    if (state.columnVisibility[c.key] != null) c.visible = state.columnVisibility[c.key];
                });
            }
            if (state.sortKey) {
                this.store.setSort(state.sortKey);
                if (state.sortDir === 'desc' && this.store.sortDir === 'asc') {
                    this.store.setSort(state.sortKey);
                }
            }
            if (state.groupBy) {
                this.store.setGroupBy(state.groupBy);
            }
        } catch { /* ignore corrupt state */ }
    }

    private clearState(key: string): void {
        try { localStorage.removeItem(STORAGE_PREFIX + key); } catch { /* ignore */ }
    }

    // ─── Public API ───

    getData(): RowData[] { return this.store.rawData; }

    setData(data: RowData[]): void {
        this.store.setData(data);
        this.render();
    }

    setLoading(loading: boolean): void {
        this.$shell.toggleClass('dt-loading', loading);
    }

    updateRow(id: string | number, updatedRow: RowData): void {
        this.store.updateRow(id, updatedRow);
        this.render();
    }

    removeRow(id: string | number): void {
        this.store.removeRow(id);
        this.render();
    }

    getSelectedRows(): RowData[] { return this.store.getSelectedRows(); }

    refresh(): void {
        if (this.store.serverMode) { this.fetchAndRender(); }
        else { this.render(); }
    }

    on(event: string, fn: (...args: any[]) => void): void {
        this.bus.on(event, fn);
    }

    destroy(): void {
        if (this.fetchDebounceTimer) clearTimeout(this.fetchDebounceTimer);
        this.filterBuilder?.destroy();
        this.$fbContainer?.remove();
        this.toastManager.destroy();
        this.headerMenu.destroy();
        this.tableHeader.destroy();
        this.tableBody.destroy();
        this.pagination.destroy();
        this.batchPanel.destroy();
        this.columnSettings.destroy();
        this.toolbar.destroy();
        this.$shell.remove();
    }
}
