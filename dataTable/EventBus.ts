type Listener = (...args: any[]) => void;

export class EventBus {
    private listeners: Map<string, Set<Listener>> = new Map();

    on(event: string, fn: Listener): void {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, new Set());
        }
        this.listeners.get(event)!.add(fn);
    }

    off(event: string, fn: Listener): void {
        this.listeners.get(event)?.delete(fn);
    }

    emit(event: string, ...args: any[]): void {
        this.listeners.get(event)?.forEach(fn => {
            try { fn(...args); } catch (e) { console.error(`EventBus error [${event}]:`, e); }
        });
    }

    once(event: string, fn: Listener): void {
        const wrapper = (...args: any[]) => {
            this.off(event, wrapper);
            fn(...args);
        };
        this.on(event, wrapper);
    }
}
