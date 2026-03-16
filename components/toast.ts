/**
 * JQC Toast — notification toasts.
 *
 * Usage:
 *   <div data-scope="toast-container"></div>
 *
 * From any scope: dispatch a custom event or call toast.show()
 */

import { signal, computed } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'info' | 'warn' | 'error';
}

let _toastId = 0;

jqc.scope('toast-container', () => {
  const toasts = signal<Toast[]>([]);

  function show(message: string, type: Toast['type'] = 'info', duration = 3000) {
    const id = ++_toastId;
    toasts.value = [...toasts.value, { id, message, type }];
    setTimeout(() => dismiss(id), duration);
  }

  function dismiss(id: number) {
    toasts.value = toasts.value.filter(t => t.id !== id);
  }

  return { toasts, show, dismiss };
});

jqc.template('toast-container', html`
  <div class="jqc-toasts">
    <template data-for="toast in toasts" data-key="toast.id">
      <div data-class:toast-success="toast.type === 'success'"
           data-class:toast-info="toast.type === 'info'"
           data-class:toast-warn="toast.type === 'warn'"
           data-class:toast-error="toast.type === 'error'"
           class="jqc-toast"
           data-on:click="dismiss(toast.id)">
        <span data-text="toast.message"></span>
        <button data-on:click.stop="dismiss(toast.id)">&times;</button>
      </div>
    </template>
  </div>
`);
