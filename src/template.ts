/**
 * JQC Template Utilities
 *
 * The "HTML in JS strings is cringe" solution kit:
 *
 *   html`...`  — tagged template for markup (syntax highlighting, auto-join, null-safe)
 *   css`...`   — tagged template that auto-scopes and injects a <style> tag
 *   each()     — reactive list rendering from <template> elements (no string concat!)
 *   clone()    — pull a <template> from the page and stamp out instances
 *
 * Philosophy: keep HTML in the document whenever possible.
 * When you MUST generate markup in JS, make it as painless as possible.
 */

import { Signal, effect } from './reactivity';

// ─────────────────────────────────────────────
// html`...` — Tagged template for markup
// ─────────────────────────────────────────────

/**
 * Tagged template literal for HTML.
 *
 * Why bother when JS template literals already interpolate?
 * 1. Editor extensions (lit-html, es6-string-html) give you syntax highlighting
 * 2. Arrays auto-join (no more `.join('')` everywhere)
 * 3. Falsy values (null, undefined, false) → empty string instead of "null"/"undefined"
 * 4. Signals auto-unwrap: passing a Signal interpolates its current value
 *
 * ```ts
 * const items = ['a','b','c'];
 * const maybe = null;
 * const count = signal(5);
 *
 * html`
 *   <ul>
 *     ${items.map(i => html`<li>${i}</li>`)}
 *   </ul>
 *   ${maybe}
 *   <span>Count: ${count}</span>
 * `
 * // → "<ul><li>a</li><li>b</li><li>c</li></ul>\n<span>Count: 5</span>"
 * ```
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): string {
  return strings.reduce((out, str, i) => {
    if (i >= values.length) return out + str;
    const val = values[i];
    let rendered: string;

    if (val == null || val === false) {
      rendered = '';
    } else if (val instanceof Signal) {
      rendered = String(val.peek());
    } else if (Array.isArray(val)) {
      rendered = val.join('');
    } else {
      rendered = String(val);
    }

    return out + str + rendered;
  }, '');
}

// ─────────────────────────────────────────────
// escapeHtml — prevent XSS in dynamic content
// ─────────────────────────────────────────────

const _escapeMap: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

/**
 * Escape HTML entities to prevent XSS when inserting dynamic content.
 *
 * Use this when interpolating user-supplied values into HTML:
 * ```ts
 * html`<div>${escapeHtml(userInput)}</div>`
 * ```
 *
 * The `data-text` directive auto-escapes via jQuery's `.text()`.
 * The `data-html` directive does NOT escape — use only with trusted content.
 */
export function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, ch => _escapeMap[ch]);
}

// ─────────────────────────────────────────────
// css`...` — Scoped styles with auto-injection
// ─────────────────────────────────────────────

let _cssCounter = 0;
const _injectedCSS = new Set<string>();
const _sheetMap = new Map<string, CSSStyleSheet>();

export interface ScopedStyle {
  /** The scoped class name to add to your root element */
  readonly scope: string;
  /** The generated style ID */
  readonly id: string;
  /** Inject into <head> (idempotent — safe to call multiple times) */
  inject(): void;
  /** Remove from <head> */
  remove(): void;
  /** The raw CSS string (with scope applied) */
  readonly cssText: string;
}

/**
 * Tagged template for scoped CSS.
 *
 * Uses `&` as the scope placeholder (like SCSS/CSS nesting).
 * Auto-generates a unique scope class.
 * Lazily injects into `<head>` on first `.inject()` call.
 *
 * ```ts
 * const styles = css`
 *   & {
 *     display: flex;
 *     gap: 8px;
 *   }
 *   & .value {
 *     font-weight: bold;
 *     font-size: 24px;
 *   }
 *   & .value.negative {
 *     color: var(--danger, #ef4444);
 *   }
 * `;
 *
 * // In component setup:
 * ctx.$root.addClass(styles.scope);
 * styles.inject();
 * ```
 *
 * You can also interpolate theme values:
 * ```ts
 * const primary = '#6366f1';
 * const styles = css`
 *   & button { background: ${primary}; }
 * `;
 * ```
 */
export function css(strings: TemplateStringsArray, ...values: unknown[]): ScopedStyle {
  const id = `jqc-s${++_cssCounter}`;
  const scopeClass = id;

  // Build raw CSS from template literal
  const rawCSS = strings.reduce((out, str, i) => {
    return out + str + (i < values.length ? String(values[i] ?? '') : '');
  }, '');

  // Replace `&` with the scope class selector
  const scopedCSS = rawCSS.replace(/&/g, `.${scopeClass}`);

  return {
    scope: scopeClass,
    id,
    cssText: scopedCSS,

    inject() {
      if (_injectedCSS.has(id)) return;
      _injectedCSS.add(id);

      // Prefer adoptable stylesheets (shared, no DOM clutter)
      if ('adoptedStyleSheets' in document && typeof CSSStyleSheet === 'function') {
        try {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(scopedCSS);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          _sheetMap.set(id, sheet);
          return;
        } catch {
          // Fall through to <style> tag fallback
        }
      }
      // Fallback for older browsers
      $('head').append(`<style data-jqc-css="${id}">${scopedCSS}</style>`);
    },

    remove() {
      // Remove adoptable stylesheet if used
      const sheet = _sheetMap.get(id);
      if (sheet) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
        _sheetMap.delete(id);
      }
      $(`style[data-jqc-css="${id}"]`).remove();
      _injectedCSS.delete(id);
    },
  };
}

// ─────────────────────────────────────────────
// clone() — Stamp out <template> elements
// ─────────────────────────────────────────────

/**
 * Clone a `<template>` element's content as a jQuery object.
 *
 * ```html
 * <!-- in your HTML -->
 * <template id="card-tpl">
 *   <div class="card">
 *     <h3 data-ref="title"></h3>
 *     <p data-ref="body"></p>
 *   </div>
 * </template>
 * ```
 * ```ts
 * const $card = clone('#card-tpl');
 * $card.find('[data-ref="title"]').text('Hello');
 * $card.find('[data-ref="body"]').text('World');
 * $('#container').append($card);
 * ```
 */
export function clone(templateSelector: string): JQuery {
  const tpl = $(templateSelector)[0];
  if (!tpl || !(tpl instanceof HTMLTemplateElement)) {
    throw new Error(`[JQC] clone(): no <template> found for "${templateSelector}"`);
  }
  const fragment = tpl.content.cloneNode(true) as DocumentFragment;
  return $(fragment.children as unknown as HTMLElement[]);
}

// ─────────────────────────────────────────────
// each() — Reactive list rendering
// ─────────────────────────────────────────────

/**
 * Key extraction function — each item needs a stable identity
 * so we can diff the list and reuse DOM nodes.
 */
export type KeyFn<T> = (item: T, index: number) => string | number;

/**
 * Called for each item to hydrate a cloned template instance.
 * Receives the jQuery element (cloned from template) and the item data.
 * Can optionally return a cleanup function.
 */
export type ItemHydrator<T> = ($el: JQuery, item: T, index: number) => void | (() => void);

export interface EachOptions<T> {
  /** The container to render items into */
  $container: JQuery;
  /** Reactive signal or function containing the items array */
  items: Signal<T[]> | (() => T[]);
  /** Selector for a <template> element to clone for each item, OR raw HTML string */
  template: string;
  /** Extract a unique key per item for efficient diffing */
  key: KeyFn<T>;
  /** Hydrate each cloned template with item data */
  hydrate: ItemHydrator<T>;
  /** Optional: CSS class to add during enter animation */
  enterClass?: string;
  /** Optional: CSS class to add during leave animation (element removed after transitionend) */
  leaveClass?: string;
}

interface TrackedItem {
  key: string | number;
  $el: JQuery;
  cleanup?: () => void;
}

/**
 * Reactive list rendering — the jQuery-native alternative to v-for / .map().
 *
 * Instead of nuking innerHTML and rebuilding from strings on every change,
 * this diffs by key and surgically adds/removes/reorders real DOM nodes.
 *
 * Two template modes:
 *   1. `<template>` element selector — HTML lives in the page (recommended)
 *   2. Raw HTML string — for when you can't put templates in the page
 *
 * ```html
 * <template id="todo-tpl">
 *   <li class="todo">
 *     <input type="checkbox" data-ref="check" />
 *     <span data-ref="text"></span>
 *     <button data-ref="delete">×</button>
 *   </li>
 * </template>
 * <ul id="todo-list"></ul>
 * ```
 *
 * ```ts
 * const todos = ctx.signal([
 *   { id: 1, text: 'Buy milk', done: false },
 *   { id: 2, text: 'Write code', done: true },
 * ]);
 *
 * const dispose = each({
 *   $container: ctx.ref('#todo-list'),
 *   items: todos,
 *   template: '#todo-tpl',
 *   key: (t) => t.id,
 *   hydrate($el, todo) {
 *     $el.find('[data-ref="text"]').text(todo.text);
 *     $el.find('[data-ref="check"]').prop('checked', todo.done);
 *   },
 *   enterClass: 'todo-enter',
 *   leaveClass: 'todo-leave',
 * });
 * ```
 */
export function each<T>(options: EachOptions<T>): () => void {
  const { $container, template, key: keyFn, hydrate, enterClass, leaveClass } = options;
  let tracked: TrackedItem[] = [];

  // Determine how to create new elements
  const isTemplateSelector = template.startsWith('#') || template.startsWith('.');
  const createEl = (): JQuery => {
    if (isTemplateSelector) {
      return clone(template);
    }
    return $(template);
  };

  // Items can be a signal or a function
  const getItems = options.items instanceof Signal
    ? () => options.items instanceof Signal ? options.items.value : []
    : options.items as () => T[];

  const dispose = effect(() => {
    const items = getItems();
    const newKeys = items.map((item, i) => keyFn(item, i));
    const oldKeyMap = new Map(tracked.map((t, i) => [t.key, i]));
    const newTracked: TrackedItem[] = [];

    // 1. Determine which items are new, existing, or removed
    const newKeySet = new Set(newKeys);

    // Remove items not in new list
    for (const old of tracked) {
      if (!newKeySet.has(old.key)) {
        old.cleanup?.();
        if (leaveClass) {
          old.$el.addClass(leaveClass);
          old.$el.one('transitionend animationend', () => old.$el.remove());
          // Safety: remove after 1s even if no transition
          setTimeout(() => old.$el.remove(), 1000);
        } else {
          old.$el.remove();
        }
      }
    }

    // 2. Build new tracked list, reusing existing DOM nodes where possible
    for (let i = 0; i < items.length; i++) {
      const k = newKeys[i];
      const existingIdx = oldKeyMap.get(k);

      if (existingIdx !== undefined && newKeySet.has(k)) {
        // Reuse existing node — just re-hydrate with new data
        const existing = tracked[existingIdx];
        existing.cleanup?.();
        const cleanup = (hydrate(existing.$el, items[i], i) ?? undefined) as (() => void) | undefined;
        newTracked.push({ key: k, $el: existing.$el, cleanup });
      } else {
        // Create new node
        const $el = createEl();
        const cleanup = (hydrate($el, items[i], i) ?? undefined) as (() => void) | undefined;

        if (enterClass) {
          $el.addClass(enterClass);
          requestAnimationFrame(() => $el.removeClass(enterClass));
        }

        newTracked.push({ key: k, $el, cleanup });
      }
    }

    // 3. Reorder DOM to match new array order
    // Detach all, then re-append in order (jQuery handles this efficiently)
    for (const t of newTracked) {
      $container.append(t.$el);
    }

    tracked = newTracked;
  });

  // Return cleanup function
  return () => {
    dispose();
    for (const t of tracked) {
      t.cleanup?.();
      t.$el.remove();
    }
    tracked = [];
  };
}

// ─────────────────────────────────────────────
// refs() — Query data-ref attributes
// ─────────────────────────────────────────────

/**
 * Build a ref map from `data-ref` attributes within a root element.
 *
 * ```html
 * <div id="my-component">
 *   <span data-ref="title">Hello</span>
 *   <input data-ref="input" type="text" />
 *   <button data-ref="submit">Go</button>
 * </div>
 * ```
 *
 * ```ts
 * const $ = refs($('#my-component'));
 * $.title.text('New title');
 * $.input.val();
 * $.submit.prop('disabled', true);
 * ```
 */
export function refs($root: JQuery): Record<string, JQuery> {
  const map: Record<string, JQuery> = {};
  $root.find('[data-ref]').each(function () {
    const name = $(this).attr('data-ref')!;
    map[name] = $(this);
  });
  // Proxy for lazy resolution (refs added after initial query)
  return new Proxy(map, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      // Sanitize prop to prevent selector injection
      if (!/^[a-zA-Z_][\w-]*$/.test(prop)) return $();
      const $el = $root.find(`[data-ref="${prop}"]`);
      if ($el.length) {
        target[prop] = $el;
        return $el;
      }
      return $();
    },
  });
}
