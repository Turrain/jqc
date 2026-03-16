import $ from 'jquery';
import { ColumnDef, TableEvent } from '../types';
import { EventBus } from '../EventBus';
import { DataStore } from '../DataStore';
import { HeaderMenu } from './HeaderMenu';
import { ColumnSettings } from './ColumnSettings';

export class TableHeader {
    private $head: JQuery;
    private $row: JQuery;
    private columns: ColumnDef[];
    private columnSettings: ColumnSettings | null = null;
    private store: DataStore;
    private bus: EventBus;
    private headerMenu: HeaderMenu;
    private onRender: () => void;
    private applyWidths: () => void;

    // Resize state
    private resizeCol: ColumnDef | null = null;
    private resizeTh: HTMLElement | null = null;
    private resizeStartX: number = 0;
    private resizeStartW: number = 0;

    // Drag reorder state
    private dragSrcKey: string | null = null;

    constructor(
        $table: JQuery,
        columns: ColumnDef[],
        store: DataStore,
        bus: EventBus,
        headerMenu: HeaderMenu,
        onRender: () => void,
        applyWidths: () => void
    ) {
        this.columns = columns;
        this.store = store;
        this.bus = bus;
        this.headerMenu = headerMenu;
        this.onRender = onRender;
        this.applyWidths = applyWidths;

        this.$head = $('<thead></thead>').appendTo($table);
        this.$row = $('<tr></tr>').appendTo(this.$head);

        $(document).on('mousemove.dt-resize', (e) => this.onResize(e));
        $(document).on('mouseup.dt-resize', () => this.endResize());
    }

    get $headerRow(): JQuery {
        return this.$row;
    }

    private getVisibleCols(): ColumnDef[] {
        return this.columns.filter(c => c.visible);
    }

    render(): void {
        this.$row.empty();

        // Checkbox column
        const $thCheck = $('<th class="dt-cc"></th>');
        const $cb = $('<input type="checkbox">');
        $cb.on('change', () => {
            this.store.toggleSelectAll($cb.prop('checked'));
            this.onRender();
        });
        $thCheck.append($cb);
        this.$row.append($thCheck);

        this.getVisibleCols().forEach(col => {
            const $th = $('<th></th>')
                .css('width', col.width + 'px')
                .attr('data-key', col.key);

            if (col.sortable) $th.addClass('sortable');
            if (this.store.sortKey === col.key) $th.addClass('sorted');

            // Draggable
            $th.attr('draggable', 'true');
            $th.on('dragstart', (e) => this.onDragStart(e, col));
            $th.on('dragover', (e) => this.onDragOver(e));
            $th.on('dragleave', (e) => $(e.currentTarget).removeClass('dt-dol dt-dor'));
            $th.on('drop', (e) => this.onDrop(e));
            $th.on('dragend', (e) => {
                $(e.currentTarget).removeClass('dt-ds');
                this.$row.find('th').removeClass('dt-dol dt-dor');
            });

            // Context menu
            $th.on('contextmenu', (e) => this.headerMenu.open(e as any, col));

            // Sort on click
            if (col.sortable) {
                $th.on('click', (e) => {
                    if ($(e.target).closest('.dt-rh').length) return;
                    this.store.setSort(col.key);
                    this.onRender();
                });
            }

            const arrow = this.store.sortKey === col.key
                ? `<span class="dt-si ${this.store.sortDir === 'desc' ? 'desc' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m18 15-6-6-6 6"/></svg></span>`
                : `<span class="dt-si"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m18 15-6-6-6 6"/></svg></span>`;

            $th.html(`${col.label}${arrow}`);

            // Resize handle
            const $handle = $('<div class="dt-rh"></div>');
            $handle.on('mousedown', (e) => this.startResize(e, col, $th[0]));
            $th.append($handle);

            this.$row.append($th);
        });

        // Column settings — clickable last th
        if (this.columnSettings) {
            const cs = this.columnSettings;
            const $thPlus = $(`<th class="dt-col-plus-th" title="Настройка столбцов">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>
                </svg>
            </th>`);
            $thPlus.on('click', (e) => {
                e.stopPropagation();
                cs.toggle($thPlus);
            });
            this.$row.append($thPlus);
        }
    }

    setColumnSettings(cs: ColumnSettings): void {
        this.columnSettings = cs;
    }

    updateSelectionCheckbox(): void {
        const $cb = this.$row.find('.dt-cc input');
        if (!$cb.length) return;
        const filtered = this.store.getFiltered();
        const paged = this.store.getPaged(filtered);
        const allSel = paged.length > 0 && paged.every(r => this.store.selectedIds.has(r.id));
        const someSel = paged.some(r => this.store.selectedIds.has(r.id));
        ($cb[0] as HTMLInputElement).checked = allSel;
        ($cb[0] as HTMLInputElement).indeterminate = someSel && !allSel;
    }

    // ─── Resize ───

    private startResize(e: JQuery.MouseDownEvent, col: ColumnDef, th: HTMLElement): void {
        e.preventDefault();
        e.stopPropagation();
        this.resizeCol = col;
        this.resizeTh = th;
        this.resizeStartX = e.clientX;
        this.resizeStartW = col.width;
        $(th).find('.dt-rh').addClass('active');
    }

    private onResize(e: JQuery.MouseMoveEvent): void {
        if (!this.resizeCol) return;
        this.resizeCol.width = Math.max(this.resizeCol.minWidth, this.resizeStartW + (e.clientX - this.resizeStartX));
        this.applyWidths();
        // applyWidths updates grid-template-columns on all rows
    }

    private endResize(): void {
        if (!this.resizeCol) return;
        if (this.resizeTh) $(this.resizeTh).find('.dt-rh').removeClass('active');
        this.resizeCol = null;
        this.resizeTh = null;
        this.bus.emit(TableEvent.ColumnResize);
        this.onRender();
    }

    // ─── Drag reorder ───

    private onDragStart(e: JQuery.DragStartEvent, col: ColumnDef): void {
        this.dragSrcKey = col.key;
        $(e.currentTarget).addClass('dt-ds');
        e.originalEvent!.dataTransfer!.effectAllowed = 'move';
    }

    private onDragOver(e: JQuery.DragOverEvent): void {
        e.preventDefault();
        const $th = $(e.currentTarget);
        const key = $th.attr('data-key');
        if (!key || key === this.dragSrcKey) return;
        const rect = $th[0].getBoundingClientRect();
        const mid = rect.left + rect.width / 2;
        $th.removeClass('dt-dol dt-dor');
        if ((e.clientX ?? 0) < mid) $th.addClass('dt-dol');
        else $th.addClass('dt-dor');
    }

    private onDrop(e: JQuery.DropEvent): void {
        e.preventDefault();
        const $target = $(e.currentTarget);
        const targetKey = $target.attr('data-key');
        if (!targetKey || targetKey === this.dragSrcKey) return;

        const srcIdx = this.columns.findIndex(c => c.key === this.dragSrcKey);
        if (srcIdx < 0) return;
        const [moved] = this.columns.splice(srcIdx, 1);
        const rect = $target[0].getBoundingClientRect();
        const mid = rect.left + rect.width / 2;
        const insertIdx = this.columns.findIndex(c => c.key === targetKey);
        if ((e.clientX ?? 0) < mid) this.columns.splice(insertIdx, 0, moved);
        else this.columns.splice(insertIdx + 1, 0, moved);
        this.bus.emit(TableEvent.ColumnReorder);
        this.onRender();
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        $(document).off('mousemove.dt-resize');
        $(document).off('mouseup.dt-resize');
        this.$head.remove();
    }
}
