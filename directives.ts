/**
 * JQC Directives — Alpine.js-like declarative bindings in HTML.
 *
 * The ultimate "HTML stays in the page" solution.
 * Instead of writing render functions, you annotate existing DOM:
 *
 * ```html
 * <div data-jqc="counter">
 *   <button data-on:click="decrement">−</button>
 *   <span data-text="count">0</span>
 *   <button data-on:click="increment">+</button>
 *   <span data-show="isNegative" class="warning">Gone negative!</span>
 *   <div data-class:loading="isLoading">Content</div>
 * </div>
 * ```
 *
 * Then in JS you just define the reactive scope:
 *
 * ```ts
 * attach('[data-jqc="counter"]', (ctx) => {
 *   const count = ctx.signal(0);
 *   return {
 *     count,
 *     isNegative: ctx.computed(() => count.value < 0),
 *     isLoading: signal(false),
 *     increment: () => count.update(n => n + 1),
 *     decrement: () => count.update(n => n - 1),
 *   };
 * });
 * ```
 *
 * Supported directives:
 *   data-text="key"          → $el.text(scope.key.value)
 *   data-html="key"          → $el.html(scope.key.value)
 *   data-show="key"          → $el.toggle(!!scope.key.value)
 *   data-class:name="key"    → $el.toggleClass('name', !!scope.key.value)
 *   data-attr:name="key"     → $el.attr('name', scope.key.value)
 *   data-prop:name="key"     → $el.prop('name', scope.key.value)
 *   data-css:prop="key"      → $el.css('prop', scope.key.value)
 *   data-val="key"           → $el.val(scope.key.value) (two-way!)
 *   data-on:event="method"   → $el.on('event', scope.method)
 *   data-ref="name"          → available as scope.$refs.name
 *
 * Inspired by: Alpine.js (x-text, x-bind, x-on), Stimulus (data-action),
 * Knockout.js (data-bind), Vue (v-bind, v-on)
 */

import { Signal, Computed, effect, type ReactiveEffect } from './reactivity';
import { type ComponentContext } from './core';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

/** A reactive scope — the return value of the setup function */
export type Scope = Record<string, Signal<any> | Computed<any> | ((...args: any[]) => any) | any>;

/** Directive processor function */
type DirectiveProcessor = (
  $el: JQuery,
  binding: DirectiveBinding,
  scope: Scope,
  disposeList: Array<() => void>,
) => void;

interface DirectiveBinding {
  /** Full attribute name, e.g. "data-class:active" */
  attr: string;
  /** Directive name, e.g. "class" */
  name: string;
  /** Modifier after ':', e.g. "active" in data-class:active */
  arg: string | null;
  /** Attribute value — the scope key, e.g. "isActive" */
  expression: string;
}

// ─────────────────────────────────────────────
// Scope value resolution
// ─────────────────────────────────────────────

/**
 * Resolve a scope expression to its reactive value.
 * If it's a Signal/Computed, returns .value (and thus auto-tracks in effects).
 * If it's a raw value, returns it directly.
 * Supports dot notation: "user.name" → scope.user.value.name
 */
function resolve(scope: Scope, expr: string): any {
  const parts = expr.split('.');
  let current: any = scope;

  for (const part of parts) {
    if (current == null) return undefined;
    current = current[part];
    // Unwrap signals/computeds at each level
    if (current instanceof Signal || current instanceof Computed) {
      current = current.value;
    }
  }

  return current;
}

/**
 * Get a raw function from scope (don't call .value — we want the function itself).
 */
function resolveMethod(scope: Scope, expr: string): ((...args: any[]) => any) | undefined {
  const parts = expr.split('.');
  let current: any = scope;

  for (let i = 0; i < parts.length; i++) {
    if (current == null) return undefined;
    const part = parts[i];

    if (i < parts.length - 1) {
      current = current[part];
      if (current instanceof Signal || current instanceof Computed) {
        current = current.peek();
      }
    } else {
      // Last part — get it raw (it should be a function)
      current = current[part];
    }
  }

  return typeof current === 'function' ? current : undefined;
}

// ─────────────────────────────────────────────
// Built-in directive processors
// ─────────────────────────────────────────────

const directives: Record<string, DirectiveProcessor> = {
  text($el, { expression }, scope, disposeList) {
    disposeList.push(
      effect(() => { $el.text(resolve(scope, expression) ?? ''); }),
    );
  },

  html($el, { expression }, scope, disposeList) {
    disposeList.push(
      effect(() => { $el.html(resolve(scope, expression) ?? ''); }),
    );
  },

  show($el, { expression }, scope, disposeList) {
    disposeList.push(
      effect(() => { $el.toggle(!!resolve(scope, expression)); }),
    );
  },

  hide($el, { expression }, scope, disposeList) {
    disposeList.push(
      effect(() => { $el.toggle(!resolve(scope, expression)); }),
    );
  },

  class($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    disposeList.push(
      effect(() => { $el.toggleClass(arg, !!resolve(scope, expression)); }),
    );
  },

  attr($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    disposeList.push(
      effect(() => {
        const val = resolve(scope, expression);
        if (val == null || val === false) {
          $el.removeAttr(arg);
        } else {
          $el.attr(arg, val === true ? '' : String(val));
        }
      }),
    );
  },

  prop($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    disposeList.push(
      effect(() => { $el.prop(arg, resolve(scope, expression)); }),
    );
  },

  css($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const prop = arg.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    disposeList.push(
      effect(() => { $el.css(prop, resolve(scope, expression)); }),
    );
  },

  val($el, { expression }, scope, disposeList) {
    // Two-way binding: signal → input AND input → signal
    const target = scope[expression];

    // Signal → DOM
    disposeList.push(
      effect(() => {
        const val = resolve(scope, expression);
        if ($el.val() !== String(val)) {
          $el.val(val ?? '');
        }
      }),
    );

    // DOM → Signal (if it's a writable signal)
    if (target instanceof Signal && !(target instanceof Computed)) {
      const handler = function (this: HTMLElement) {
        const val = $(this).val();
        // Type coercion for number inputs
        const inputType = $(this).attr('type');
        if (inputType === 'number' || inputType === 'range') {
          target.value = Number(val);
        } else if ($(this).is('[type="checkbox"]')) {
          target.value = (this as HTMLInputElement).checked;
        } else {
          target.value = val;
        }
      };
      $el.on('input change', handler);
      disposeList.push(() => $el.off('input change', handler));
    }
  },

  on($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const method = resolveMethod(scope, expression);
    if (!method) {
      console.warn(`[JQC] data-on:${arg}="${expression}" — method not found in scope`);
      return;
    }

    // Support modifiers via dot notation: data-on:click.prevent="handler"
    const [eventName, ...modifiers] = arg.split('.');

    const handler = function (this: HTMLElement, e: JQuery.Event) {
      if (modifiers.includes('prevent')) e.preventDefault();
      if (modifiers.includes('stop')) e.stopPropagation();
      method.call(scope, e, this);
      if (modifiers.includes('once')) $el.off(eventName, handler);
    };

    $el.on(eventName, handler);
    disposeList.push(() => $el.off(eventName, handler));
  },

  ref() {
    // refs are collected separately, not processed as reactive bindings
  },
};

// ─────────────────────────────────────────────
// Directive parser
// ─────────────────────────────────────────────

const DIRECTIVE_PREFIX = 'data-';
const DIRECTIVE_NAMES = new Set(Object.keys(directives));

function parseDirectives($el: JQuery): DirectiveBinding[] {
  const bindings: DirectiveBinding[] = [];
  const el = $el[0];
  if (!el || !el.attributes) return bindings;

  for (const attr of Array.from(el.attributes)) {
    if (!attr.name.startsWith(DIRECTIVE_PREFIX)) continue;

    const afterPrefix = attr.name.slice(DIRECTIVE_PREFIX.length);
    // e.g. "class:active", "on:click.prevent", "text", "show"
    const colonIdx = afterPrefix.indexOf(':');
    const name = colonIdx >= 0 ? afterPrefix.slice(0, colonIdx) : afterPrefix;

    if (!DIRECTIVE_NAMES.has(name)) continue;

    const arg = colonIdx >= 0 ? afterPrefix.slice(colonIdx + 1) : null;

    bindings.push({
      attr: attr.name,
      name,
      arg,
      expression: attr.value,
    });
  }

  return bindings;
}

// ─────────────────────────────────────────────
// attach() — Mount a reactive scope onto existing DOM
// ─────────────────────────────────────────────

export interface AttachInstance {
  /** The reactive scope object */
  scope: Scope;
  /** jQuery refs collected from data-ref attributes */
  $refs: Record<string, JQuery>;
  /** Tear everything down */
  destroy(): void;
}

/**
 * Attach a reactive scope to existing DOM elements.
 * Scans for directive attributes and auto-wires them.
 *
 * This is the "zero JS templates" approach — all HTML lives in your .html file,
 * JS just defines the reactive data and methods.
 *
 * ```html
 * <div id="counter">
 *   <button data-on:click="dec">−</button>
 *   <span data-text="display">0</span>
 *   <button data-on:click="inc">+</button>
 *   <input data-val="step" type="number" value="1" min="1" />
 *   <span data-show="isNeg" style="color:red">Negative!</span>
 * </div>
 * ```
 *
 * ```ts
 * import { attach, signal, computed } from 'jqc';
 *
 * const instance = attach('#counter', () => {
 *   const count = signal(0);
 *   const step = signal(1);
 *   return {
 *     count,
 *     step,
 *     display: computed(() => String(count.value)),
 *     isNeg: computed(() => count.value < 0),
 *     inc: () => count.update(n => n + step.peek()),
 *     dec: () => count.update(n => n - step.peek()),
 *   };
 * });
 *
 * // later:
 * instance.destroy();
 * ```
 */
export function attach(
  selectorOrEl: string | JQuery | HTMLElement,
  setup: () => Scope,
): AttachInstance {
  const $root = $(selectorOrEl as any);
  if ($root.length === 0) {
    throw new Error(`[JQC] attach(): no element found for "${selectorOrEl}"`);
  }

  const disposeList: Array<() => void> = [];
  const scope = setup();

  // Collect $refs
  const $refs: Record<string, JQuery> = {};
  $root.find('[data-ref]').addBack('[data-ref]').each(function () {
    $refs[$(this).attr('data-ref')!] = $(this);
  });
  scope.$refs = $refs;

  // Process directives on root and all descendants
  const processEl = ($el: JQuery) => {
    const bindings = parseDirectives($el);
    for (const binding of bindings) {
      const processor = directives[binding.name];
      if (processor) {
        processor($el, binding, scope, disposeList);
      }
    }
  };

  processEl($root);
  $root.find('*').each(function () {
    processEl($(this));
  });

  $root.attr('data-jqc-attached', 'true');

  return {
    scope,
    $refs,
    destroy() {
      for (const fn of disposeList) fn();
      disposeList.length = 0;
      $root.removeAttr('data-jqc-attached');
    },
  };
}

/**
 * Auto-discover and attach all elements with `data-jqc` attribute.
 * Looks up the setup function from a registry.
 *
 * ```html
 * <div data-jqc="counter">...</div>
 * <div data-jqc="search-box">...</div>
 * ```
 *
 * ```ts
 * import { register, boot } from 'jqc';
 *
 * register('counter', () => { ... });
 * register('search-box', () => { ... });
 *
 * // On DOM ready:
 * boot(); // finds and attaches all [data-jqc] elements
 * ```
 */
const _registry = new Map<string, () => Scope>();

export function register(name: string, setup: () => Scope): void {
  _registry.set(name, setup);
}

export function boot(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
  const instances: AttachInstance[] = [];
  $(root).find('[data-jqc]').each(function () {
    const name = $(this).attr('data-jqc')!;
    const setup = _registry.get(name);
    if (!setup) {
      console.warn(`[JQC] boot(): no registered component "${name}"`);
      return;
    }
    instances.push(attach(this, setup));
  });
  return instances;
}

// ─────────────────────────────────────────────
// Custom directive registration
// ─────────────────────────────────────────────

/**
 * Register a custom directive.
 *
 * ```ts
 * registerDirective('tooltip', ($el, { expression }, scope, disposeList) => {
 *   disposeList.push(
 *     effect(() => $el.attr('title', resolve(scope, expression))),
 *   );
 * });
 * ```
 *
 * Then use it in HTML: `<button data-tooltip="helpText">?</button>`
 */
export function registerDirective(name: string, processor: DirectiveProcessor): void {
  directives[name] = processor;
  DIRECTIVE_NAMES.add(name);
}
