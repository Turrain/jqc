import $ from 'jquery';
import { RowData } from '../types';
import { DataStore } from '../DataStore';

export class Pagination {
    private $el: JQuery;
    private $ppSel: JQuery;
    private $pgInfo: JQuery;
    private $pgNav: JQuery;
    private store: DataStore;
    private onRender: () => void;

    constructor($shell: JQuery, store: DataStore, onRender: () => void) {
        this.store = store;
        this.onRender = onRender;

        this.$el = $(`
            <div class="dt-footer">
                <div class="dt-pp">Показать
                    <select>
                        <option value="10">10</option>
                        <option value="25" selected>25</option>
                        <option value="50">50</option>
                        <option value="100">100</option>
                    </select>
                    на странице
                </div>
                <div class="dt-pginfo"></div>
                <div class="dt-pag"></div>
            </div>
        `).appendTo($shell);

        this.$ppSel = this.$el.find('select');
        this.$pgInfo = this.$el.find('.dt-pginfo');
        this.$pgNav = this.$el.find('.dt-pag');

        this.$ppSel.on('change', () => {
            this.store.setPerPage(parseInt(this.$ppSel.val() as string));
            this.onRender();
        });
    }

    render(filtered: RowData[]): void {
        const totalPages = this.store.getTotalPages(filtered);
        const page = this.store.page;
        if (page > totalPages) this.store.setPage(totalPages);

        const total = this.store.getTotalCount(filtered);
        const start = (this.store.page - 1) * this.store.perPage + 1;
        const end = Math.min(this.store.page * this.store.perPage, total);
        this.$pgInfo.text(`${start}\u2013${end} из ${total}`);

        let html = `<button ${page <= 1 ? 'disabled' : ''} data-p="${page - 1}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m15 18-6-6 6-6"/></svg>
        </button>`;

        const maxBtns = 5;
        let startP = Math.max(1, page - Math.floor(maxBtns / 2));
        let endP = Math.min(totalPages, startP + maxBtns - 1);
        if (endP - startP < maxBtns - 1) startP = Math.max(1, endP - maxBtns + 1);

        for (let i = startP; i <= endP; i++) {
            html += `<button class="${i === page ? 'cur' : ''}" data-p="${i}">${i}</button>`;
        }

        html += `<button ${page >= totalPages ? 'disabled' : ''} data-p="${page + 1}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m9 18 6-6-6-6"/></svg>
        </button>`;

        this.$pgNav.html(html);
        this.$pgNav.find('button[data-p]').on('click', (e) => {
            const p = parseInt($(e.currentTarget).attr('data-p')!);
            if (p >= 1 && p <= totalPages) {
                this.store.setPage(p);
                this.onRender();
            }
        });
    }

    destroy(): void {
        this.$el.remove();
    }
}
