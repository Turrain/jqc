import $ from 'jquery';
import { ColumnDef, RowData, TableEvent, BatchChange, EditorOption } from '../types';
import { EventBus } from '../EventBus';
import { DataStore } from '../DataStore';

export class BatchPanel {
    private $overlay: JQuery;
    private $panel: JQuery;
    private $body: JQuery;
    private $sub: JQuery;
    private $footInfo: JQuery;
    private $applyBtn: JQuery;
    private columns: ColumnDef[];
    private store: DataStore;
    private bus: EventBus;
    private onRender: () => void;
    private changes: BatchChange = {};

    constructor(columns: ColumnDef[], store: DataStore, bus: EventBus, onRender: () => void) {
        this.columns = columns;
        this.store = store;
        this.bus = bus;
        this.onRender = onRender;

        this.$overlay = $('<div class="dt-batch-overlay"></div>').appendTo('body');
        this.$panel = $(`
            <div class="dt-batch-panel">
                <div class="dt-bp-head">
                    <div>
                        <div class="dt-bp-title">Массовое изменение</div>
                        <div class="dt-bp-sub">Редактирование 0 записей</div>
                    </div>
                    <button class="dt-bp-close">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
                    </button>
                </div>
                <div class="dt-bp-body"></div>
                <div class="dt-bp-foot">
                    <div class="dt-bp-foot-info">Нет изменений</div>
                    <div class="dt-bp-foot-actions">
                        <button class="dt-bp-cancel">Отмена</button>
                        <button class="dt-bp-apply" disabled>Применить</button>
                    </div>
                </div>
            </div>
        `).appendTo('body');

        this.$body = this.$panel.find('.dt-bp-body');
        this.$sub = this.$panel.find('.dt-bp-sub');
        this.$footInfo = this.$panel.find('.dt-bp-foot-info');
        this.$applyBtn = this.$panel.find('.dt-bp-apply');

        this.$panel.find('.dt-bp-close').on('click', () => this.close());
        this.$panel.find('.dt-bp-cancel').on('click', () => this.close());
        this.$overlay.on('click', () => this.close());
        this.$applyBtn.on('click', () => this.apply());
    }

    open(): void {
        if (this.store.selectedIds.size === 0) return;
        this.changes = {};
        this.$overlay.addClass('open');
        this.$panel.addClass('open');
        this.$sub.text(`Редактирование: ${this.store.selectedIds.size}`);
        this.renderFields();
        this.updateFooter();
    }

    close(): void {
        this.$overlay.removeClass('open');
        this.$panel.removeClass('open');
        this.changes = {};
    }

    isOpen(): boolean {
        return this.$panel.hasClass('open');
    }

    private getOptionValue(o: string | EditorOption): string {
        return typeof o === 'string' ? o : o.value;
    }

    private getOptionLabel(o: string | EditorOption): string {
        return typeof o === 'string' ? o : o.label;
    }

    private renderFields(): void {
        this.$body.empty();
        const rows = this.store.getSelectedRows();
        if (!rows.length) return;

        const editableCols = this.columns.filter(c => c.editable && c.visible);
        editableCols.forEach(col => {
            const values = rows.map(r => this.store.getValue(r, col.key));
            const unique = [...new Set(values.map(String))];
            const allSame = unique.length === 1;
            const currentVal = allSame ? values[0] : '';

            const $field = $('<div class="dt-bp-field"></div>');

            const $head = $('<div class="dt-bp-field-head"></div>');
            $head.append(`<span class="dt-bp-field-label">${col.label}</span>`);

            const $right = $('<div style="display:flex;align-items:center;gap:8px"></div>');
            if (!allSame) {
                $right.append(`<span class="dt-bp-field-mixed">${unique.length} значений</span>`);
            } else {
                $right.append(`<span class="dt-bp-field-same">Одинаковые</span>`);
            }

            const $clearBtn = $('<button class="dt-bp-field-clear hidden">Сброс</button>');
            $clearBtn.on('click', () => {
                delete this.changes[col.key];
                this.renderFields();
                this.updateFooter();
            });
            $right.append($clearBtn);
            $head.append($right);
            $field.append($head);

            let $input: JQuery;
            if (col.editorType === 'select' || col.editorType === 'autocomplete') {
                $input = $('<select class="dt-bp-input"></select>');
                if (!allSame && !this.changes.hasOwnProperty(col.key)) {
                    $input.append($('<option disabled selected></option>').val('__mixed__').text('\u2014 Оставить текущие \u2014'));
                }
                (col.options || []).forEach((o: any) => {
                    const val = this.getOptionValue(o);
                    const lbl = this.getOptionLabel(o);
                    const selected = this.changes.hasOwnProperty(col.key) ? this.changes[col.key] === val : (allSame && currentVal === val);
                    $input.append($('<option></option>').val(val).text(lbl).prop('selected', selected));
                });
            } else if (col.editorType === 'date') {
                $input = $('<input type="date" class="dt-bp-input mono">').val(
                    this.changes.hasOwnProperty(col.key) ? this.changes[col.key] : (allSame ? currentVal : '')
                );
            } else if (col.editorType === 'number') {
                $input = $('<input type="number" class="dt-bp-input mono" min="0" step="100">');
                $input.val(this.changes.hasOwnProperty(col.key) ? this.changes[col.key] : (allSame ? currentVal : ''));
                if (!allSame) $input.attr('placeholder', 'Разные значения');
            } else {
                $input = $('<input type="text" class="dt-bp-input">');
                $input.val(this.changes.hasOwnProperty(col.key) ? this.changes[col.key] : (allSame ? currentVal : ''));
                if (!allSame) $input.attr('placeholder', 'Разные \u2014 введите для замены');
            }

            if (this.changes.hasOwnProperty(col.key)) {
                $input.addClass('changed');
                $clearBtn.removeClass('hidden');
            }

            const onChange = () => {
                const v = col.editorType === 'number' ? Number($input.val()) : $input.val();
                if (v === '__mixed__') {
                    delete this.changes[col.key];
                } else {
                    this.changes[col.key] = v;
                }
                $input.addClass('changed');
                $clearBtn.removeClass('hidden');
                this.updateFooter();
            };
            $input.on('input change', onChange);

            $field.append($input);
            this.$body.append($field);
        });
    }

    private updateFooter(): void {
        const n = Object.keys(this.changes).length;
        const rows = this.store.selectedIds.size;
        if (n === 0) {
            this.$footInfo.text('Нет изменений');
            this.$applyBtn.prop('disabled', true);
        } else {
            const total = n * rows;
            this.$footInfo.html(
                `<strong style="color:var(--dt-acc)">${n}</strong> полей ` +
                `\u00d7 <strong style="color:var(--dt-acc)">${rows}</strong> записей ` +
                `= <strong style="color:var(--dt-t1)">${total}</strong> обновлений`
            );
            this.$applyBtn.prop('disabled', false);
        }
    }

    private apply(): void {
        const n = Object.keys(this.changes).length;
        if (!n) return;
        const total = this.store.applyBatch(this.changes);
        const rowCount = this.store.selectedIds.size;
        this.close();
        this.onRender();
        this.bus.emit(TableEvent.Toast, {
            message: `Обновлено <strong>${total}</strong> ячеек в <strong>${rowCount}</strong> записях`,
            type: 'success',
        });
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        this.$overlay.remove();
        this.$panel.remove();
    }
}
