import $ from 'jquery';
import { ColumnDef, RowData, TableEvent, TableOptions, EditorOption } from '../types';
import { EventBus } from '../EventBus';
import { DataStore } from '../DataStore';

export class TableBody {
    private $body: JQuery;
    private columns: ColumnDef[];
    private store: DataStore;
    private bus: EventBus;
    private onRender: () => void;
    private options: TableOptions;

    constructor(
        $table: JQuery,
        columns: ColumnDef[],
        store: DataStore,
        bus: EventBus,
        onRender: () => void,
        options: TableOptions
    ) {
        this.columns = columns;
        this.store = store;
        this.bus = bus;
        this.onRender = onRender;
        this.options = options;
        this.$body = $('<tbody></tbody>').appendTo($table);

        // Click outside to commit editing
        $(document).on('mousedown.dt-editout', (e) => {
            if (!this.store.editingCell) return;
            if ($(e.target).closest('td.editing').length) return;
            this.store.commitCurrentEdit(this.$body.closest('.dt-shell'));
            this.onRender();
        });
    }

    private getVisibleCols(): ColumnDef[] {
        return this.columns.filter(c => c.visible);
    }

    render(filtered: RowData[]): void {
        this.$body.empty();
        const vc = this.getVisibleCols();
        const paged = this.store.getPaged(filtered);

        if (!this.store.groupBy) {
            if (this.options.allowRowAdd) {
                this.$body.append(this.buildCreateRow(vc));
            }
            if (!paged.length) {
                this.$body.append(`<tr><td colspan="${vc.length + 2}" class="dt-empty">Нет результатов</td></tr>`);
                return;
            }
            paged.forEach(row => {
                const $tr = this.buildDataRow(row, vc);
                this.$body.append($tr);
                this.options.onRowCreated?.($tr, row);
            });
        } else {
            const groupCol = this.columns.find(c => c.key === this.store.groupBy);

            // Seed all possible groups from column options (empty groups shown)
            // Map: displayLabel → { rawValue, rows }
            const groups = new Map<string, { rawValue: any; rows: RowData[] }>();

            if (groupCol?.options?.length) {
                for (const o of groupCol.options) {
                    const isObj = typeof o !== 'string';
                    const val = isObj ? (o as any).value : o;
                    const lbl = isObj ? (o as any).label : o;
                    groups.set(lbl, { rawValue: val, rows: [] });
                }
            }

            // Fill data into groups
            paged.forEach(row => {
                const gv = this.store.getDisplayValue(row, this.store.groupBy!);
                const rawVal = this.store.getValue(row, this.store.groupBy!);
                if (!groups.has(gv)) groups.set(gv, { rawValue: rawVal, rows: [] });
                groups.get(gv)!.rows.push(row);
            });

            if (!groups.size) {
                if (this.options.allowRowAdd) {
                    this.$body.append(this.buildCreateRow(vc));
                }
                this.$body.append(`<tr><td colspan="${vc.length + 2}" class="dt-empty">Нет результатов</td></tr>`);
                return;
            }

            let groupIndex = 0;
            groups.forEach(({ rawValue, rows }, gv) => {
                const collapsed = this.store.collapsedGroups.has(gv);

                const $gtr = $('<tr class="dt-group-row"></tr>');
                const $gtd = $(`<td colspan="${vc.length + 2}"></td>`);
                ($gtd[0] as HTMLElement).style.setProperty('--gh', String(groupIndex * 30));
                groupIndex++;
                $gtd.html(`
                    <div class="dt-group-label">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="${collapsed ? 'collapsed' : ''}">
                            <path d="m6 9 6 6 6-6"/>
                        </svg>
                        ${gv}
                        <span class="dt-group-count">${rows.length}</span>
                    </div>
                `);
                $gtd.on('click', () => {
                    this.store.toggleGroupCollapse(gv);
                    this.onRender();
                });
                $gtr.append($gtd);
                this.$body.append($gtr);

                if (!collapsed) {
                    if (this.options.allowRowAdd) {
                        this.$body.append(this.buildCreateRow(vc, { [this.store.groupBy!]: rawValue }));
                    }
                    if (rows.length) {
                        rows.forEach(row => {
                            const $tr = this.buildDataRow(row, vc);
                            this.$body.append($tr);
                            this.options.onRowCreated?.($tr, row);
                        });
                    }
                }
            });
        }
    }

    private buildCreateRow(vc: ColumnDef[], overrides: Partial<RowData> = {}): JQuery {
        const $tr = $('<tr class="dt-create-row"></tr>');
        const $td = $(`<td colspan="${vc.length + 2}"></td>`);
        $td.html(`
            <div class="dt-create-label">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 5v14M5 12h14"/>
                </svg>
                + Новая запись\u2026
            </div>
        `);
        $td.on('click', () => {
            const row = this.store.createRow(overrides as RowData);
            this.onRender();
            const firstEditable = vc.find(c => c.editable);
            if (firstEditable) {
                setTimeout(() => {
                    this.store.startEdit(row.id, firstEditable.key);
                    this.onRender();
                }, 50);
            }
            this.bus.emit(TableEvent.Toast, { message: 'Новая запись создана', type: 'info' });
        });
        $tr.append($td);
        return $tr;
    }

    private buildDataRow(row: RowData, vc: ColumnDef[]): JQuery {
        const $tr = $('<tr></tr>');
        if (this.store.selectedIds.has(row.id)) $tr.addClass('selected');

        // Checkbox
        const $tdC = $('<td class="dt-cc"></td>');
        const $cb = $('<input type="checkbox">').prop('checked', this.store.selectedIds.has(row.id));
        $cb.on('change', () => {
            this.store.toggleSelect(row.id, $cb.prop('checked'));
            this.onRender();
        });
        $tdC.append($cb);
        $tr.append($tdC);

        vc.forEach(col => {
            const $td = $('<td></td>');
            const v = this.store.getValue(row, col.key);
            const isEditing = this.store.editingCell?.rowId === row.id && this.store.editingCell?.colKey === col.key;

            // Focus indicator
            const fc = this.store.focusedCell;
            if (fc && fc.rowId === row.id && fc.colKey === col.key && !isEditing) {
                $td.addClass('dt-focused');
            }

            if (isEditing) {
                $td.addClass('editing');
                this.buildEditor($td, row, col, v);
            } else {
                const dirty = this.store.isDirty(row.id, col.key);
                this.renderCellContent($td, col, v, row, dirty);
                if (dirty) $td.addClass('dirty');
                if (col.editable) {
                    $td.addClass('editable');
                    $td.on('mousedown', (e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        this.store.commitCurrentEdit(this.$body.closest('.dt-shell'));
                        setTimeout(() => {
                            this.store.startEdit(row.id, col.key);
                            this.onRender();
                        }, 0);
                    });
                }
                // Click any cell → set focus
                $td.on('click', () => {
                    this.store.setFocus(row.id, col.key);
                    this.onRender();
                });
            }
            $tr.append($td);
        });
        // Empty cell to match the "+" column in header
        $tr.append('<td class="dt-col-plus-td"></td>');
        return $tr;
    }

    private renderCellContent($td: JQuery, col: ColumnDef, value: any, row: RowData, isDirty: boolean): void {
        if (isDirty) {
            // Show the dirty value directly — col.render reads from the unchanged row object
            $td.text(this.store.getDisplayValue(row, col.key));
        } else if (col.render) {
            const rendered = col.render(value, row);
            if (typeof rendered === 'string') {
                $td.html(rendered);
            } else {
                $td.empty().append(rendered);
            }
        } else {
            $td.text(String(value ?? ''));
        }
    }

    private buildEditorElement(col: ColumnDef, currentValue: any): JQuery {
        if (col.editorType === 'select' || col.editorType === 'autocomplete') {
            const opts = col.options || [];
            if (!opts.length) {
                // Fallback to text input when no options loaded
                return $('<input type="text" class="dt-ce">').val(currentValue);
            }
            const $ed = $('<select class="dt-ce"></select>');
            // Empty option for clearing the value
            $ed.append($('<option></option>').val('').text('\u2014'));
            opts.forEach((o: any) => {
                const isObj = typeof o !== 'string';
                const val = isObj ? (o as EditorOption).value : o;
                const lbl = isObj ? (o as EditorOption).label : o;
                $ed.append($('<option></option>').val(val).text(lbl).prop('selected', val === currentValue));
            });
            return $ed;
        } else if (col.editorType === 'date') {
            return $('<input type="date" class="dt-ce mono">').val(currentValue);
        } else if (col.editorType === 'number') {
            return $('<input type="number" class="dt-ce mono" min="0" step="100">').val(currentValue);
        } else {
            return $('<input type="text" class="dt-ce">').val(currentValue);
        }
    }

    private buildEditor($td: JQuery, row: RowData, col: ColumnDef, currentValue: any): void {
        const $ed = this.buildEditorElement(col, currentValue);

        if (col.editorType === 'select' || col.editorType === 'autocomplete') {
            $ed.on('change', () => {
                this.store.commitEdit(row.id, col.key, $ed.val());
                this.onRender();
            });
        }

        $ed.on('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.store.commitEdit(row.id, col.key, col.editorType === 'number' ? Number($ed.val()) : $ed.val());
                this.onRender();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.store.cancelEdit();
                this.onRender();
            } else if (e.key === 'Tab') {
                e.preventDefault();
                this.store.commitEdit(row.id, col.key, col.editorType === 'number' ? Number($ed.val()) : $ed.val());
                this.moveToNext(row.id, col.key, e.shiftKey);
            }
            e.stopPropagation();
        });
        $ed.on('mousedown click', (e) => e.stopPropagation());

        $td.append($ed);
        requestAnimationFrame(() => {
            $ed.trigger('focus');
            if ($ed.attr('type') === 'text') ($ed[0] as HTMLInputElement).select();
        });
    }

    private moveToNext(currentRowId: string | number, currentColKey: string, reverse: boolean): void {
        const vc = this.getVisibleCols().filter(c => c.editable);
        const filtered = this.store.getFiltered();
        const paged = this.store.getPaged(filtered);
        const rowIds = paged.map(r => r.id);
        const colKeys = vc.map(c => c.key);

        let ri = rowIds.indexOf(currentRowId);
        let ci = colKeys.indexOf(currentColKey);
        if (ri < 0 || ci < 0) return;

        if (reverse) { ci--; if (ci < 0) { ci = colKeys.length - 1; ri--; } }
        else { ci++; if (ci >= colKeys.length) { ci = 0; ri++; } }

        if (ri >= 0 && ri < rowIds.length) {
            this.store.startEdit(rowIds[ri], colKeys[ci]);
            this.onRender();
        }
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        $(document).off('mousedown.dt-editout');
        this.$body.remove();
    }
}
