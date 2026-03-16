import $ from 'jquery';
import { EventBus } from '../EventBus';
import { TableEvent, ToastPayload } from '../types';

const ICONS: Record<string, string> = {
    success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>`,
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
    warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m10.29 3.86-8.6 14.86a2 2 0 0 0 1.71 3h17.2a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>`,
};

export class ToastManager {
    private $container: JQuery;
    private bus: EventBus;

    constructor(bus: EventBus) {
        this.bus = bus;
        this.$container = $('<div class="dt-toasts"></div>').appendTo('body');
        this.bus.on(TableEvent.Toast, (payload: ToastPayload) => this.show(payload.message, payload.type));
    }

    show(message: string, type: 'success' | 'info' | 'warn' = 'success'): void {
        const $t = $(`<div class="dt-toast ${type}">${ICONS[type] || ICONS.info}${message}</div>`);
        this.$container.append($t);
        setTimeout(() => {
            $t.addClass('leaving');
            $t.on('animationend', () => $t.remove());
        }, 2800);
    }

    destroy(): void {
        this.$container.remove();
    }
}
