import $ from 'jquery';
import { ColumnDef, TableEvent } from '../types';
import { EventBus } from '../EventBus';
import { DataStore } from '../DataStore';

interface MenuItem {
    icon: string;
    label: string;
    action: () => void;
    cls?: string;
}

export class HeaderMenu {
    private $menu: JQuery;
    private bus: EventBus;
    private store: DataStore;
    private columns: ColumnDef[];
    private onRender: () => void;

    constructor(bus: EventBus, store: DataStore, columns: ColumnDef[], onRender: () => void) {
        this.bus = bus;
        this.store = store;
        this.columns = columns;
        this.onRender = onRender;

        this.$menu = $('<div class="dt-hmenu"></div>').appendTo('body');

        $(document).on('click.hmenu', () => this.close());
        $(document).on('contextmenu.hmenu', (e) => {
            if (!$(e.target).closest('th').length) this.close();
        });
    }

    open(e: JQuery.ContextMenuEvent, col: ColumnDef): void {
        e.preventDefault();
        this.$menu.empty();

        const items: (MenuItem | { sep: true })[] = [
            {
                icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 15-6-6-6 6"/></svg>`,
                label: 'По возрастанию',
                action: () => { this.store.setSort(col.key); if (this.store.sortDir !== 'asc') this.store.setSort(col.key); this.onRender(); },
            },
            {
                icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>`,
                label: 'По убыванию',
                action: () => {
                    if (this.store.sortKey !== col.key) this.store.setSort(col.key);
                    if (this.store.sortDir !== 'desc') this.store.setSort(col.key);
                    this.onRender();
                },
            },
            { sep: true as const },
        ];

        if (col.groupable) {
            items.push({
                icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
                label: this.store.groupBy === col.key ? 'Разгруппировать' : `Группировать: ${col.label}`,
                action: () => {
                    this.store.setGroupBy(this.store.groupBy === col.key ? null : col.key);
                    this.onRender();
                },
            });
            items.push({ sep: true as const });
        }

        items.push({
            icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`,
            label: 'Автоширина',
            action: () => { col.width = col.minWidth + 60; this.onRender(); },
        });

        items.push({ sep: true as const });

        items.push({
            icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
            label: 'Скрыть столбец',
            cls: 'danger',
            action: () => {
                const visCols = this.columns.filter(c => c.visible);
                if (visCols.length <= 1) return;
                col.visible = false;
                this.bus.emit(TableEvent.ColumnVisibility);
                this.onRender();
            },
        });

        items.forEach(it => {
            if ('sep' in it && it.sep === true) {
                this.$menu.append('<div class="dt-hms"></div>');
                return;
            }
            const item = it as MenuItem;
            const $el = $(`<div class="dt-hmi ${item.cls || ''}">${item.icon}<span>${item.label}</span></div>`);
            $el.on('click', () => { item.action(); this.close(); });
            this.$menu.append($el);
        });

        this.$menu.css({ left: e.clientX, top: e.clientY }).addClass('open');
    }

    close(): void {
        this.$menu.removeClass('open');
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        $(document).off('click.hmenu');
        $(document).off('contextmenu.hmenu');
        this.$menu.remove();
    }
}
