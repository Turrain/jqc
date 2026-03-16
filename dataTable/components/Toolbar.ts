import $ from 'jquery';
import { ColumnDef, TableOptions } from '../types';
import { EventBus } from '../EventBus';
import { DataStore } from '../DataStore';

export class Toolbar {
    private $el: JQuery;
    private $search: JQuery;
    private $groupDD: JQuery | null = null;
    private $groupBtn: JQuery | null = null;
    private bus: EventBus;
    private store: DataStore;
    private columns: ColumnDef[];
    private onRender: () => void;
    private searchTimer: ReturnType<typeof setTimeout> | null = null;
    private $filterBtn: JQuery | null = null;

    constructor(
        $shell: JQuery,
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

        this.$el = $('<div class="dt-toolbar"></div>').appendTo($shell);

        // Search (left-aligned)
        const $searchBox = $(`
            <div class="dt-search-box">
                <svg class="dt-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                </svg>
                <input type="text" placeholder="\u041f\u043e\u0438\u0441\u043a\u2026">
            </div>
        `).appendTo(this.$el);
        this.$search = $searchBox.find('input');
        this.$search.on('input', () => {
            this.store.setSearch(this.$search.val() as string);
            // Debounce for server mode, immediate for client mode
            if (this.store.serverMode) {
                if (this.searchTimer) clearTimeout(this.searchTimer);
                this.searchTimer = setTimeout(() => this.onRender(), 300);
            } else {
                this.onRender();
            }
        });

        // Filter button (left, after search)
        if (options.filterFields?.length) {
            this.$filterBtn = $(`
                <button class="dt-ib dt-filter-btn" data-tip="Фильтр">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
                    </svg>
                    <span class="dt-filter-badge"></span>
                </button>
            `).appendTo(this.$el);
        }

        // Group-by (left, after search)
        if (options.allowGrouping !== false) {
            const $groupAnchor = $('<div class="dt-group-anchor"></div>').appendTo(this.$el);
            this.$groupBtn = $(`
                <button class="dt-ib" data-tip="Group by">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                    </svg>
                    Группировка
                </button>
            `).appendTo($groupAnchor);
            this.$groupDD = $('<div class="dt-group-dd"></div>').appendTo($groupAnchor);

            this.$groupBtn.on('click', (e) => {
                e.stopPropagation();
                this.$groupDD!.toggleClass('open');
                this.$groupBtn!.toggleClass('on');
                this.renderGroupDD();
            });

            $(document).on('click.groupdd', (e) => {
                if (!$(e.target).closest('.dt-group-anchor').length) {
                    this.$groupDD?.removeClass('open');
                    this.$groupBtn?.removeClass('on');
                }
            });
        }
    }

    get $toolbar(): JQuery {
        return this.$el;
    }

    get $filter(): JQuery | null { return this.$filterBtn; }

    updateFilterBadge(count: number): void {
        if (!this.$filterBtn) return;
        const $badge = this.$filterBtn.find('.dt-filter-badge');
        if (count > 0) {
            $badge.text(count).addClass('vis');
            this.$filterBtn.addClass('on');
        } else {
            $badge.text('').removeClass('vis');
            this.$filterBtn.removeClass('on');
        }
    }

    updateCount(_n: number): void {}

    private renderGroupDD(): void {
        if (!this.$groupDD) return;
        this.$groupDD.empty();
        const $none = $(`<div class="dt-group-dd-item none-item ${this.store.groupBy === null ? 'active' : ''}">Без группировки</div>`);
        $none.on('click', () => {
            this.store.setGroupBy(null);
            this.$groupDD!.removeClass('open');
            this.$groupBtn?.removeClass('on');
            this.onRender();
        });
        this.$groupDD.append($none);

        this.columns.filter(c => c.groupable && c.visible).forEach(col => {
            const $item = $(`<div class="dt-group-dd-item ${this.store.groupBy === col.key ? 'active' : ''}">${col.label}</div>`);
            $item.on('click', () => {
                this.store.setGroupBy(col.key);
                this.$groupDD!.removeClass('open');
                this.$groupBtn?.removeClass('on');
                this.onRender();
            });
            this.$groupDD!.append($item);
        });
    }

    updateColumns(cols: ColumnDef[]): void {
        this.columns = cols;
    }

    destroy(): void {
        $(document).off('click.groupdd');
        this.$el.remove();
    }
}
