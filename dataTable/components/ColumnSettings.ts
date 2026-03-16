import $ from 'jquery';
import { ColumnDef, TableEvent } from '../types';
import { EventBus } from '../EventBus';

export class ColumnSettings {
    private $anchor: JQuery;
    private $btn: JQuery;
    private $panel: JQuery;
    private $list: JQuery;
    private columns: ColumnDef[];
    private bus: EventBus;
    private onRender: () => void;
    private dragSrcIdx: number | null = null;

    constructor(
        columns: ColumnDef[],
        bus: EventBus,
        onRender: () => void
    ) {
        this.columns = columns;
        this.bus = bus;
        this.onRender = onRender;

        // Anchor lives in body so the panel can overflow the table
        this.$anchor = $('<div class="dt-cs-anchor"></div>').appendTo('body');

        this.$btn = $(); // placeholder, will be the <th> button — set via attachToHeader

        this.$panel = $(`
            <div class="dt-cs">
                <div class="dt-cs-head">Столбцы<button class="dt-cs-reset">Сбросить</button></div>
                <div class="dt-cs-list"></div>
            </div>
        `).appendTo(this.$anchor);

        this.$list = this.$panel.find('.dt-cs-list');

        $(document).on('click.colsettings', (e) => {
            if (!$(e.target).closest('.dt-cs-anchor').length && !$(e.target).closest('.dt-col-plus-btn').length) {
                this.$panel.removeClass('open');
            }
        });

        this.$panel.find('.dt-cs-reset').on('click', () => {
            this.bus.emit('columns:reset');
        });
    }

    toggle($btn: JQuery): void {
        // Position panel near the button
        const off = $btn.offset()!;
        this.$anchor.css({ position: 'fixed', top: off.top + $btn.outerHeight()! + 4, right: 16, left: 'auto', zIndex: 200 });
        this.$panel.toggleClass('open');
    }

    render(): void {
        this.$list.empty();
        this.columns.forEach((col, idx) => {
            const $item = $(`
                <div class="dt-cs-item" draggable="true" data-idx="${idx}">
                    <span class="dt-cs-grip">
                        <svg viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/>
                            <circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>
                            <circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>
                        </svg>
                    </span>
                    <span class="dt-cs-label">${col.label}</span>
                    <button class="dt-ct ${col.visible ? 'on' : ''}"></button>
                </div>
            `);

            $item.find('.dt-ct').on('click', (e) => {
                e.stopPropagation();
                const visCols = this.columns.filter(c => c.visible);
                if (col.visible && visCols.length <= 1) return;
                col.visible = !col.visible;
                this.bus.emit(TableEvent.ColumnVisibility);
                this.onRender();
            });

            $item.on('dragstart', () => { this.dragSrcIdx = idx; $item.addClass('dragging'); });
            $item.on('dragover', (e) => { e.preventDefault(); $item.addClass('drag-over'); });
            $item.on('dragleave', () => $item.removeClass('drag-over'));
            $item.on('drop', (e) => {
                e.preventDefault();
                $item.removeClass('drag-over');
                if (this.dragSrcIdx === null || this.dragSrcIdx === idx) return;
                const [moved] = this.columns.splice(this.dragSrcIdx, 1);
                this.columns.splice(idx, 0, moved);
                this.bus.emit(TableEvent.ColumnReorder);
                this.onRender();
            });
            $item.on('dragend', () => { $item.removeClass('dragging'); this.dragSrcIdx = null; });

            this.$list.append($item);
        });
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        $(document).off('click.colsettings');
        this.$anchor.remove();
    }
}
