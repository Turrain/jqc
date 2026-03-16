/**
 * JQC Context Menu — right-click dropdown menu.
 *
 * Generic context menu that can be used anywhere.
 * The datatable uses it for header column menus.
 *
 * Usage:
 *   <div data-scope="context-menu"></div>
 */

import { signal } from '../src/reactivity';
import { html } from '../src/template';
import { jqc } from '../src/directives';

export interface MenuItem {
  label: string;
  action: string;
  icon?: string;
  hidden?: boolean;
  separator?: boolean;
}

jqc.scope('context-menu', () => {
  const open = signal(false);
  const x = signal(0);
  const y = signal(0);
  const items = signal<MenuItem[]>([]);
  const context = signal<any>(null); // arbitrary context data (e.g. column key)

  function show(posX: number, posY: number, menuItems: MenuItem[], ctx?: any) {
    x.value = posX;
    y.value = posY;
    items.value = menuItems;
    context.value = ctx ?? null;
    open.value = true;
  }

  function close() {
    open.value = false;
  }

  // The actual action handling is done by the parent scope
  // via data-on:click="handleMenuAction(item.action, context)"

  return { open, x, y, items, context, show, close };
});

jqc.template('context-menu', html`
  <div class="jqc-ctx-menu" data-show="open"
       data-css:left="x + 'px'" data-css:top="y + 'px'"
       data-on:click.outside="close()">
    <template data-for="item in items" data-key="item.label">
      <template data-if="!item.hidden">
        <template data-if="item.separator">
          <hr class="jqc-ctx-sep" />
        </template>
        <template data-if="!item.separator">
          <button class="jqc-ctx-item"
                  data-on:click="close()"
                  data-text="item.label">
          </button>
        </template>
      </template>
    </template>
  </div>
`);
