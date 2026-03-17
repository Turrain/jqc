/**
 * JQC Core — The component engine.
 *
 * Two render strategies:
 *   1. SIGNAL MODE (recommended): render() runs ONCE, effects handle surgical updates.
 *      This is the Solid.js model and plays perfectly with jQuery's imperative nature.
 *   2. TEMPLATE MODE: classic "state changes → full re-render" for simple components.
 *
 * Also: provide/inject context propagation, compound children, middleware pipeline,
 * scoped styles, error boundaries, transition helpers.
 *
 * Inspired by: Solid.js (signals), Vue 3 (provide/inject, lifecycle), Svelte (stores),
 * Lit (template + granular updates), React (composition, error boundaries).
 */

import {
  Signal,
  Computed,
  ReactiveEffect,
  signal,
  computed,
  effect,
  batch,
  untracked,
} from './reactivity';
import type { ReadableStore, WritableStore } from './stores';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export type LifecycleHook =
  | 'beforeMount'
  | 'mounted'
  | 'beforeUpdate'
  | 'updated'
  | 'beforeDestroy'
  | 'destroyed';

export type SlotFn<Props = Record<string, any>> = (props: Props) => string;

export interface ThemeTokens {
  [key: string]: string | number;
}

/** Reactive prop definition for Tier 3 components */
export interface PropDef {
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  default?: any;
  required?: boolean;
  validate?: (value: any) => boolean;
}

/** Event handler — accepts jQuery event objects */
type JQHandler = (this: HTMLElement, e: JQuery.TriggeredEvent, ...args: any[]) => void;

/** Middleware — composable behavior extension */
export interface Middleware<S extends object = any> {
  name: string;
  /** Priority: lower runs first. Default 100. */
  priority?: number;
  /** Called during setup, before user's setup fn */
  beforeSetup?(ctx: ComponentContext<S>): void;
  /** Called during setup, after user's setup fn */
  afterSetup?(ctx: ComponentContext<S>): void;
  /** Wraps setState — can transform the patch before it's applied */
  onStateChange?(prev: S, patch: Partial<S>, ctx: ComponentContext<S>): Partial<S>;
  /** Called on errors during render or effects */
  onError?(error: unknown, ctx: ComponentContext<S>): void;
  /** Called on destroy */
  onDestroy?(ctx: ComponentContext<S>): void;
}

// ─────────────────────────────────────────────
// Context Registry (provide/inject)
// ─────────────────────────────────────────────

export const _contextMap = new WeakMap<HTMLElement, Map<symbol | string, any>>();

export function _findContext(el: HTMLElement, key: symbol | string): any {
  let current: HTMLElement | null = el;
  while (current) {
    const ctx = _contextMap.get(current);
    if (ctx?.has(key)) return ctx.get(key);
    current = current.parentElement;
  }
  return undefined;
}

// ─────────────────────────────────────────────
// ComponentContext<S>
// ─────────────────────────────────────────────

export class ComponentContext<S extends object> {
  readonly uid: string;
  private _$root: JQuery;
  private _signals = new Map<string, Signal<any>>();
  private _effects: Array<() => void> = []; // dispose fns
  private _delegated: Array<{ event: string; selector: string; handler: JQHandler }> = [];
  private _hooks: Partial<Record<LifecycleHook, Array<() => void>>> = {};
  private _children = new Map<string, ComponentInstance<any>>();
  private _middlewares: Middleware<S>[] = [];
  private _isMounted = false;
  private _isDestroyed = false;

  // Template mode state (optional — only used if component uses template mode)
  private _templateState: S | null = null;
  private _renderFn: ((state: S, ctx: ComponentContext<S>) => string) | null = null;
  private _updateQueued = false;

  constructor($root: JQuery, uid: string) {
    this._$root = $root;
    this.uid = uid;
    this._$root.attr('data-jqc', uid);
  }

  get $root(): JQuery {
    return this._$root;
  }

  get isMounted(): boolean {
    return this._isMounted;
  }

  // ── Signal Mode API ──

  /**
   * Create a signal scoped to this component.
   * Auto-disposed on destroy.
   */
  signal<T>(value: T, name?: string): Signal<T> {
    const s = signal(value);
    if (name) this._signals.set(name, s);
    return s;
  }

  /** Create a computed signal scoped to this component. */
  computed<T>(fn: () => T): Computed<T> {
    const c = computed(fn);
    this._effects.push(() => c.dispose());
    return c;
  }

  /**
   * Create a reactive effect scoped to this component.
   * Runs immediately, re-runs when dependencies change, auto-disposed on destroy.
   * Return a cleanup function from the callback for per-run cleanup.
   */
  effect(fn: () => void | (() => void)): () => void {
    const dispose = effect(fn);
    this._effects.push(dispose);
    return dispose;
  }

  /**
   * Bind a signal to a DOM element's property. Shorthand for a common effect pattern.
   *
   * ```ts
   * ctx.bind('.price', 'text', () => `$${price.value.toFixed(2)}`);
   * ctx.bind('.avatar', 'attr', () => ({ src: url.value }));
   * ctx.bind('.panel', 'class', () => ({ open: isOpen.value, loading: isLoading.value }));
   * ctx.bind('.modal', 'css', () => ({ display: visible.value ? 'block' : 'none' }));
   * ctx.bind('.input', 'val', () => query.value);
   * ctx.bind('.container', 'html', () => renderItems(items.value));
   * ```
   */
  bind(
    selector: string,
    method: 'text' | 'html' | 'val' | 'attr' | 'prop' | 'css' | 'class' | 'toggle' | 'show',
    getter: () => any,
  ): () => void {
    return this.effect(() => {
      const $el = this._$root.find(selector);
      if ($el.length === 0) return;
      const value = getter();

      switch (method) {
        case 'text': $el.text(value); break;
        case 'html': $el.html(value); break;
        case 'val': $el.val(value); break;
        case 'attr': $el.attr(value); break;
        case 'prop': $el.prop(value); break;
        case 'css': $el.css(value); break;
        case 'toggle': $el.toggle(!!value); break;
        case 'show': value ? $el.show() : $el.hide(); break;
        case 'class':
          if (typeof value === 'string') {
            $el.attr('class', value);
          } else if (typeof value === 'object') {
            for (const [cls, active] of Object.entries(value)) {
              $el.toggleClass(cls, !!active);
            }
          }
          break;
      }
    });
  }

  // ── Composables ──

  /**
   * Use a composable — a function that receives this context
   * and can register effects, hooks, etc. Everything auto-disposes
   * when the component is destroyed.
   *
   * ```ts
   * function useLocalStorage<T>(ctx: ComponentContext<any>, key: string, initial: T) {
   *   const state = ctx.signal(initial);
   *   ctx.hook('mounted', () => {
   *     const saved = localStorage.getItem(key);
   *     if (saved) state.value = JSON.parse(saved);
   *   });
   *   ctx.effect(() => localStorage.setItem(key, JSON.stringify(state.value)));
   *   return state;
   * }
   *
   * setup(ctx) {
   *   const theme = ctx.use(useLocalStorage);
   * }
   * ```
   */
  use<T>(composable: (ctx: ComponentContext<S>) => T): T {
    return composable(this);
  }

  // ── Reactive Props ──

  private _props: Record<string, Signal<any>> = {};

  /** Reactive props — each prop is a Signal. */
  get props(): Record<string, Signal<any>> {
    return this._props;
  }

  /** @internal — set up props from definition */
  _initProps(defs: Record<string, PropDef>, initialValues?: Record<string, any>): void {
    for (const [name, def] of Object.entries(defs)) {
      let value = initialValues?.[name] ?? def.default;
      if (def.required && value === undefined) {
        console.warn(`[JQC:${this.uid}] Required prop "${name}" is missing`);
      }
      if (def.validate && value !== undefined && !def.validate(value)) {
        console.warn(`[JQC:${this.uid}] Prop "${name}" failed validation`);
        value = def.default;
      }
      this._props[name] = signal(value);
    }
  }

  // ── CSS Custom Properties ──

  /**
   * Bind a reactive value to a CSS custom property on the root element.
   * The property updates automatically when the getter's dependencies change.
   *
   * ```ts
   * ctx.cssVar('--count-color', () => count.value > 10 ? 'red' : 'green');
   * ctx.cssVar('--progress', () => `${progress.value}%`);
   * ```
   */
  cssVar(name: string, getter: () => string): void {
    this.effect(() => {
      this._$root[0].style.setProperty(name, getter());
    });
  }

  // ── Template Mode API ──

  /**
   * Get template mode state. Only available if component was defined with template mode.
   */
  get state(): Readonly<S> {
    if (!this._templateState) {
      throw new Error(`[JQC:${this.uid}] .state is only available in template mode`);
    }
    return this._templateState;
  }

  /**
   * Set template mode state and trigger a batched re-render.
   * Works like React's setState.
   */
  setState(updater: Partial<S> | ((prev: S) => Partial<S>)): void {
    if (!this._templateState) {
      throw new Error(`[JQC:${this.uid}] .setState is only available in template mode`);
    }
    const prev = { ...this._templateState };
    const patch = typeof updater === 'function' ? updater(prev) : updater;

    // Run middleware onStateChange
    let finalPatch = patch;
    for (const mw of this._middlewares) {
      if (mw.onStateChange) {
        finalPatch = mw.onStateChange(prev, finalPatch, this);
      }
    }

    this._templateState = { ...prev, ...finalPatch } as S;
    this._scheduleTemplateUpdate();
  }

  /** @internal — template mode setup */
  _initTemplateMode(state: S, renderFn: (state: S, ctx: ComponentContext<S>) => string): void {
    this._templateState = state;
    this._renderFn = renderFn;
  }

  private _scheduleTemplateUpdate(): void {
    if (this._updateQueued || !this._isMounted) return;
    this._updateQueued = true;
    queueMicrotask(() => {
      this._updateQueued = false;
      if (!this._isMounted) return;
      this._runHook('beforeUpdate');
      this._templateRender();
      this._runHook('updated');
    });
  }

  /** @internal */
  _templateRender(): void {
    if (!this._renderFn || !this._templateState) return;
    this._$root.html(this._renderFn(this._templateState, this));
  }

  /** Force immediate template re-render */
  forceUpdate(): void {
    if (this._renderFn && this._templateState) {
      this._runHook('beforeUpdate');
      this._templateRender();
      this._runHook('updated');
    }
  }

  // ── Events ──

  /**
   * Delegated DOM event — survives re-renders because it's on the root.
   * Returns an unsubscribe function.
   *
   * ```ts
   * ctx.on('click', '.btn', (e) => { ... });
   * ctx.on('input', '.search', $.debounce(300, (e) => { ... }));
   * ```
   */
  on(event: string, selector: string, handler: JQHandler): () => void {
    this._$root.on(event, selector, handler);
    this._delegated.push({ event, selector, handler });
    return () => this._$root.off(event, selector, handler);
  }

  /**
   * One-time delegated event — automatically removed after first trigger.
   */
  once(event: string, selector: string, handler: JQHandler): void {
    this._$root.one(event, selector, handler);
  }

  // ── Custom events (component-level, not DOM) ──

  private _bus = new Map<string, Set<(...args: any[]) => void>>();

  /** Emit a custom component event */
  emit(event: string, ...args: any[]): void {
    this._bus.get(event)?.forEach(fn => fn(...args));
  }

  /** Listen to a custom component event */
  listen(event: string, fn: (...args: any[]) => void): () => void {
    if (!this._bus.has(event)) this._bus.set(event, new Set());
    this._bus.get(event)!.add(fn);
    return () => this._bus.get(event)?.delete(fn);
  }

  // ── Lifecycle ──

  hook(name: LifecycleHook, fn: () => void): void {
    (this._hooks[name] ??= []).push(fn);
  }

  /** Shorthand: hook('mounted', fn) — returns cleanup registration */
  onMount(fn: () => void | (() => void)): void {
    let cleanup: (() => void) | void;
    this.hook('mounted', () => { cleanup = fn(); });
    this.hook('beforeDestroy', () => { if (typeof cleanup === 'function') cleanup(); });
  }

  /** Shorthand: hook('beforeDestroy', fn) */
  onDestroy(fn: () => void): void {
    this.hook('beforeDestroy', fn);
  }

  /** @internal */
  _runHook(name: LifecycleHook): void {
    this._hooks[name]?.forEach(fn => {
      try {
        fn();
      } catch (err) {
        this._handleError(err);
      }
    });
  }

  // ── Refs ──

  private _refCache = new Map<string, JQuery>();
  private _refDirty = true;
  private _$refs: Record<string, JQuery> | null = null;

  /**
   * Cached jQuery selection within root. Accepts CSS selectors.
   * Invalidated on template re-renders. In signal mode DOM is stable so refs are long-lived.
   */
  ref(selector: string): JQuery {
    if (this._refDirty || !this._refCache.has(selector)) {
      this._refCache.set(selector, this._$root.find(selector));
    }
    return this._refCache.get(selector)!;
  }

  /**
   * Named refs from `data-ref` attributes in the DOM.
   * Proxy-backed: lazy lookup, cached after first access.
   *
   * ```html
   * <span data-ref="title">Hello</span>
   * <input data-ref="input" />
   * ```
   * ```ts
   * ctx.$refs.title.text('New title');
   * ctx.$refs.input.val();
   * ```
   */
  get $refs(): Record<string, JQuery> {
    if (!this._$refs) {
      const cache: Record<string, JQuery> = {};
      const $root = this._$root;
      // Eagerly collect existing refs
      $root.find('[data-ref]').each(function () {
        cache[$(this).attr('data-ref')!] = $(this);
      });
      // Proxy for lazy resolution of refs added later
      this._$refs = new Proxy(cache, {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          // Sanitize prop to prevent selector injection
          if (!/^[a-zA-Z_][\w-]*$/.test(prop)) return $();
          const $el = $root.find(`[data-ref="${prop}"]`);
          if ($el.length) { target[prop] = $el; return $el; }
          return $();
        },
      });
    }
    return this._$refs;
  }

  /** @internal — called after template render */
  _invalidateRefs(): void {
    this._refDirty = true;
    this._refCache.clear();
    this._$refs = null; // force re-scan of data-ref attributes
  }

  // ── Provide / Inject ──

  /**
   * Provide a value to descendant components (Vue-style).
   * Works through the real DOM tree — no virtual component tree needed.
   */
  provide<T>(key: symbol | string, value: T): void {
    const el = this._$root[0];
    if (!el) return;
    if (!_contextMap.has(el)) _contextMap.set(el, new Map());
    _contextMap.get(el)!.set(key, value);
  }

  /**
   * Inject a value from an ancestor component.
   * Walks up the real DOM tree looking for a provider.
   */
  inject<T>(key: symbol | string, fallback?: T): T {
    const el = this._$root[0];
    if (!el) return fallback as T;
    const found = _findContext(el, key);
    return found !== undefined ? found : (fallback as T);
  }

  // ── Children (compound composition) ──

  /**
   * Mount a child component inside this component's DOM.
   * Auto-destroyed when parent is destroyed or re-mounted at the same key.
   */
  mountChild<CS extends object>(
    key: string,
    def: ComponentDefinition<CS>,
    selector: string,
    props?: Partial<CS>,
  ): ComponentInstance<CS> {
    this._children.get(key)?.destroy();
    const $target = this._$root.find(selector);
    const instance = def.mount($target, props);
    this._children.set(key, instance);
    return instance;
  }

  /** Destroy a specific child */
  destroyChild(key: string): void {
    this._children.get(key)?.destroy();
    this._children.delete(key);
  }

  // ── Middleware ──

  /** @internal */
  _setMiddlewares(mws: Middleware<S>[]): void {
    this._middlewares = [...mws].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  }

  // ── Error handling ──

  private _errorHandlers: Array<(err: unknown) => void> = [];

  /** Register an error handler (error boundary). Errors bubble up to parent if unhandled. */
  onError(handler: (err: unknown) => void): void {
    this._errorHandlers.push(handler);
  }

  /** @internal */
  _handleError(err: unknown): void {
    // Try component-level handlers first
    if (this._errorHandlers.length > 0) {
      for (const h of this._errorHandlers) h(err);
      return;
    }
    // Try middleware handlers
    for (const mw of this._middlewares) {
      if (mw.onError) {
        mw.onError(err, this);
        return;
      }
    }
    // Unhandled — log and rethrow
    console.error(`[JQC:${this.uid}] Unhandled error:`, err);
  }

  // ── Scoped styles ──

  private static _injectedStyles = new Set<string>();

  /**
   * Inject scoped CSS for this component type.
   * Only injected once per style ID, no matter how many instances.
   * Uses a scope class that is auto-added to $root.
   */
  injectStyles(styleId: string, cssFactory: (scopeClass: string) => string): string {
    // Sanitize styleId — only allow safe characters
    const safeId = styleId.replace(/[^a-zA-Z0-9_-]/g, '');
    const scopeClass = `jqc-${safeId}`;
    this._$root.addClass(scopeClass);

    if (!ComponentContext._injectedStyles.has(safeId)) {
      const css = cssFactory(scopeClass);
      // Strip </style> sequences to prevent tag breakout
      const safeCss = css.replace(/<\/style/gi, '<\\/style');
      $('head').append(`<style data-jqc-style="${safeId}">${safeCss}</style>`);
      ComponentContext._injectedStyles.add(safeId);
    }
    return scopeClass;
  }

  // ── Transition helper ──

  /**
   * Animate an element with CSS classes (enter/leave pattern).
   * Returns a promise that resolves when the transition ends.
   *
   * ```ts
   * await ctx.transition('.modal', 'fade', 'enter');
   * await ctx.transition('.modal', 'fade', 'leave');
   * ```
   *
   * This adds classes like `fade-enter`, `fade-enter-active`, `fade-enter-to`
   * following Vue's transition class convention.
   */
  transition(selector: string, name: string, direction: 'enter' | 'leave'): Promise<void> {
    const $el = this._$root.find(selector);
    if ($el.length === 0) return Promise.resolve();

    const fromClass = `${name}-${direction}`;
    const activeClass = `${name}-${direction}-active`;
    const toClass = `${name}-${direction}-to`;

    return new Promise<void>((resolve) => {
      $el.addClass(`${fromClass} ${activeClass}`);

      // Force reflow
      void $el[0]!.offsetHeight;

      $el.removeClass(fromClass).addClass(toClass);

      const onEnd = () => {
        $el.removeClass(`${activeClass} ${toClass}`);
        resolve();
      };

      $el.one('transitionend animationend', onEnd);

      // Safety timeout — resolve even if no transition fires
      setTimeout(onEnd, 5000);
    });
  }

  // ── Internals ──

  /** @internal */
  _markMounted(): void {
    this._isMounted = true;
  }

  /** @internal */
  _destroy(): void {
    if (this._isDestroyed) return;
    this._isDestroyed = true;
    this._isMounted = false;

    this._runHook('beforeDestroy');

    // Destroy children first (leaf → root order)
    this._children.forEach(c => c.destroy());
    this._children.clear();

    // Dispose all effects
    for (const dispose of this._effects) dispose();
    this._effects = [];

    // Remove delegated events
    for (const d of this._delegated) {
      this._$root.off(d.event, d.selector, d.handler);
    }
    this._delegated = [];

    // Middleware cleanup
    for (const mw of this._middlewares) mw.onDestroy?.(this);

    // Clear bus
    this._bus.clear();

    // Clear context
    const el = this._$root[0];
    if (el) _contextMap.delete(el);

    // Clear DOM
    this._$root.removeAttr('data-jqc').empty();
    this._refCache.clear();

    this._runHook('destroyed');
  }
}

// ─────────────────────────────────────────────
// Component Definition / Instance
// ─────────────────────────────────────────────

export interface ComponentInstance<S extends object> {
  readonly ctx: ComponentContext<S>;
  getState(): Readonly<S>;
  destroy(): void;
  /** Subscribe to custom component events */
  on(event: string, fn: (...args: any[]) => void): () => void;
  /** Update reactive props externally */
  setProps(patch: Record<string, any>): void;
}

export interface ComponentDefinition<S extends object> {
  readonly name: string;
  mount($root: JQuery, initialProps?: Partial<S>): ComponentInstance<S>;
}

let _uidSeq = 0;
function uid(name: string): string {
  return `${name}-${++_uidSeq}`;
}

// ─────────────────────────────────────────────
// defineComponent — Signal Mode
// ─────────────────────────────────────────────

export interface SignalComponentOptions<S extends object> {
  name: string;
  /**
   * Render the initial DOM. Runs ONCE.
   * After this, effects handle all updates surgically.
   *
   * **Optional** — when omitted, the component attaches to whatever DOM is already
   * inside $root (Stimulus / Alpine.js style). This is the most jQuery-natural approach:
   * HTML stays in your .html file, JS just wires it up.
   *
   * Can be:
   *   - A function returning an HTML string: `(ctx) => html\`<div>...</div>\``
   *   - A CSS selector for a <template> element: `'#counter-tpl'`
   *   - Omitted entirely (attach to existing DOM)
   */
  render?: string | ((ctx: ComponentContext<S>) => string);
  /**
   * Scoped styles. Pass a ScopedStyle from css\`...\` or a raw CSS factory.
   * The scope class is auto-added to $root.
   */
  styles?: { scope: string; inject(): void } | ((scopeClass: string) => string);
  /**
   * Setup: create signals, effects, events, children.
   * This is where all the reactive wiring lives.
   * Called AFTER render (or immediately if no render), so DOM is available.
   */
  setup: (ctx: ComponentContext<S>) => void;
  /** Optional middleware */
  middleware?: Middleware<S>[];
  /** Reactive props definition */
  props?: Record<string, PropDef>;
}

/**
 * Define a signal-mode component.
 *
 * Three rendering strategies:
 *
 * **1. Attach mode (no render)** — HTML lives in the page. Most jQuery-natural.
 * ```ts
 * const Counter = define({
 *   name: 'counter',
 *   setup(ctx) {
 *     const count = ctx.signal(0);
 *     ctx.bind('[data-ref="value"]', 'text', () => count.value);
 *     // or use ctx.$refs.value.text(...)
 *   },
 * });
 * Counter.mount($('#existing-counter-html'));
 * ```
 *
 * **2. Template element** — HTML lives in a <template> tag in the page.
 * ```ts
 * const Counter = define({
 *   name: 'counter',
 *   render: '#counter-tpl',  // <template id="counter-tpl">...</template>
 *   setup(ctx) { ... },
 * });
 * ```
 *
 * **3. Render function** — for dynamic or reusable components.
 * ```ts
 * const Counter = define({
 *   name: 'counter',
 *   render: () => html\`<button class="dec">−</button><span data-ref="value">0</span>...\`,
 *   setup(ctx) { ... },
 * });
 * ```
 */
export function define<S extends object = {}>(
  options: SignalComponentOptions<S>,
): ComponentDefinition<S> {
  return {
    name: options.name,
    mount($root, initialProps) {
      const ctx = new ComponentContext<S>($root, uid(options.name));

      // Inject scoped styles
      if (options.styles) {
        if (typeof options.styles === 'function') {
          // Raw CSS factory
          ctx.injectStyles(options.name, options.styles);
        } else {
          // ScopedStyle object from css``
          $root.addClass(options.styles.scope);
          options.styles.inject();
        }
      }

      if (options.middleware?.length) {
        ctx._setMiddlewares(options.middleware);
        for (const mw of options.middleware) mw.beforeSetup?.(ctx);
      }

      // Initialize reactive props
      if (options.props) {
        ctx._initProps(options.props, initialProps as Record<string, any>);
      }

      ctx._runHook('beforeMount');

      // Render phase — three modes
      if (options.render) {
        if (typeof options.render === 'string') {
          // Template element selector
          const tpl = $(options.render)[0];
          if (tpl && tpl instanceof HTMLTemplateElement) {
            const fragment = tpl.content.cloneNode(true) as DocumentFragment;
            $root.empty().append(fragment);
          } else {
            // Treat as raw HTML string (edge case)
            $root.html(options.render);
          }
        } else {
          // Render function
          $root.html(options.render(ctx));
        }
      }
      // If no render → attach mode: DOM is already there, don't touch it

      // Setup (after DOM exists)
      try {
        options.setup(ctx);
      } catch (err) {
        ctx._handleError(err);
      }

      if (options.middleware?.length) {
        for (const mw of options.middleware) mw.afterSetup?.(ctx);
      }

      ctx._markMounted();
      ctx._runHook('mounted');

      return {
        ctx,
        getState: () => ({} as S),
        destroy: () => ctx._destroy(),
        on: (event, fn) => ctx.listen(event, fn),
        setProps: (patch: Record<string, any>) => {
          for (const [key, value] of Object.entries(patch)) {
            const prop = ctx.props[key];
            if (prop) prop.value = value;
          }
        },
      };
    },
  };
}

// ─────────────────────────────────────────────
// defineComponent — Template Mode (classic)
// ─────────────────────────────────────────────

export interface TemplateComponentOptions<S extends object> {
  name: string;
  /** Factory for initial state */
  defaultState: () => S;
  /** Setup: register events, hooks, watchers. Called once on mount. */
  setup: (ctx: ComponentContext<S>) => void;
  /** Render function — returns HTML string from current state. Runs on every state change. */
  render: (state: Readonly<S>, ctx: ComponentContext<S>) => string;
  /** Optional middleware */
  middleware?: Middleware<S>[];
  /** Reactive props definition */
  props?: Record<string, PropDef>;
}

/**
 * Define a template-mode component (classic full-render on state change).
 * Simpler mental model, but less efficient for complex UIs.
 *
 * ```ts
 * const Counter = defineTemplate<{ count: number }>({
 *   name: 'counter',
 *   defaultState: () => ({ count: 0 }),
 *   setup(ctx) {
 *     ctx.on('click', '.inc', () => ctx.setState(s => ({ count: s.count + 1 })));
 *   },
 *   render: (state) => `
 *     <button class="dec">−</button>
 *     <span>${state.count}</span>
 *     <button class="inc">+</button>
 *   `,
 * });
 * ```
 */
export function defineTemplate<S extends object>(
  options: TemplateComponentOptions<S>,
): ComponentDefinition<S> {
  return {
    name: options.name,
    mount($root, initialProps) {
      const ctx = new ComponentContext<S>($root, uid(options.name));
      const initialState = { ...options.defaultState(), ...initialProps } as S;

      ctx._initTemplateMode(initialState, options.render);

      // Initialize reactive props
      if (options.props) {
        ctx._initProps(options.props, initialProps as Record<string, any>);
      }

      if (options.middleware?.length) {
        ctx._setMiddlewares(options.middleware);
        for (const mw of options.middleware) mw.beforeSetup?.(ctx);
      }

      ctx._runHook('beforeMount');
      options.setup(ctx);
      ctx._templateRender();

      if (options.middleware?.length) {
        for (const mw of options.middleware) mw.afterSetup?.(ctx);
      }

      ctx._markMounted();
      ctx._runHook('mounted');

      return {
        ctx,
        getState: () => ctx.state,
        destroy: () => ctx._destroy(),
        on: (event, fn) => ctx.listen(event, fn),
        setProps: (patch: Record<string, any>) => {
          for (const [key, value] of Object.entries(patch)) {
            const prop = ctx.props[key];
            if (prop) prop.value = value;
          }
        },
      };
    },
  };
}

// ─────────────────────────────────────────────
// Headless Component (LEGACY — prefer Tier 2 composables)
// ─────────────────────────────────────────────

export interface HeadlessOptions<S extends object, Slots extends Record<string, any>> {
  name: string;
  defaultState: () => S;
  setup: (ctx: ComponentContext<S>) => void;
  /** Produce slot props for each named slot (ARIA attrs, data attrs, state flags) */
  slots: (state: Readonly<S>, ctx: ComponentContext<S>) => { [K in keyof Slots]: Slots[K] };
  /** Assemble rendered slots into final HTML */
  template: (rendered: { [K in keyof Slots]: string }, state: Readonly<S>) => string;
  middleware?: Middleware<S>[];
  /** Reactive props definition */
  props?: Record<string, PropDef>;
}

export interface HeadlessDefinition<S extends object, Slots extends Record<string, any>> {
  readonly name: string;
  /** Mount with consumer-provided slot renderers */
  mount(
    $root: JQuery,
    slotFns: { [K in keyof Slots]: SlotFn<Slots[K]> },
    initialProps?: Partial<S>,
  ): ComponentInstance<S>;
  /** Create a styled (opinionated) wrapper */
  styled(config: StyledConfig<S, Slots>): ComponentDefinition<S>;
}

/**
 * @deprecated Prefer Tier 2 composables (`jqc.scope()` + `ctx.use()`) for most
 * component patterns. `defineHeadless` generates HTML strings in JS — the 3-tier
 * model keeps HTML in `.html` files instead. Only use this for library code that
 * must own its own markup generation.
 */
export function defineHeadless<S extends object, Slots extends Record<string, any>>(
  options: HeadlessOptions<S, Slots>,
): HeadlessDefinition<S, Slots> {
  function buildRender(slotFns: { [K in keyof Slots]: SlotFn<Slots[K]> }) {
    return (state: Readonly<S>, ctx: ComponentContext<S>): string => {
      const slotProps = options.slots(state, ctx);
      const rendered = {} as { [K in keyof Slots]: string };
      for (const key of Object.keys(slotProps) as (keyof Slots)[]) {
        rendered[key] = slotFns[key](slotProps[key]);
      }
      return options.template(rendered, state);
    };
  }

  return {
    name: options.name,

    mount($root, slotFns, initialProps) {
      return defineTemplate<S>({
        name: options.name,
        defaultState: options.defaultState,
        setup: options.setup,
        render: buildRender(slotFns),
        middleware: options.middleware,
        props: options.props,
      }).mount($root, initialProps);
    },

    styled(config) {
      return createStyled(options, config);
    },
  };
}

// ─────────────────────────────────────────────
// Styled (Opinionated) Component (LEGACY)
// ─────────────────────────────────────────────

export interface StyledConfig<S extends object, Slots extends Record<string, any>> {
  name?: string;
  defaultTheme: ThemeTokens;
  css: (theme: ThemeTokens, scopeClass: string) => string;
  slots: (theme: ThemeTokens, scopeClass: string) => { [K in keyof Slots]: SlotFn<Slots[K]> };
  middleware?: Middleware<S>[];
}

function createStyled<S extends object, Slots extends Record<string, any>>(
  headless: HeadlessOptions<S, Slots>,
  config: StyledConfig<S, Slots>,
): ComponentDefinition<S & { theme?: DeepPartial<ThemeTokens> }> {
  const styledName = config.name ?? `${headless.name}-styled`;
  let stylesInjected = false;

  return {
    name: styledName,
    mount($root, initialProps) {
      const theme = { ...config.defaultTheme, ...(initialProps as any)?.theme };
      const scopeClass = `jqc-${styledName}`;

      if (!stylesInjected) {
        $('head').append(
          `<style data-jqc-style="${styledName}">${config.css(theme, scopeClass)}</style>`,
        );
        stylesInjected = true;
      }
      $root.addClass(scopeClass);

      const slotFns = config.slots(theme, scopeClass);

      return defineTemplate<S>({
        name: styledName,
        defaultState: headless.defaultState,
        setup: (ctx) => {
          headless.setup(ctx);
        },
        render: (state, ctx) => {
          const slotProps = headless.slots(state, ctx);
          const rendered = {} as { [K in keyof Slots]: string };
          for (const key of Object.keys(slotProps) as (keyof Slots)[]) {
            rendered[key] = slotFns[key](slotProps[key]);
          }
          return headless.template(rendered, state);
        },
        middleware: [...(headless.middleware ?? []), ...(config.middleware ?? [])],
        props: headless.props,
      }).mount($root, initialProps);
    },
  };
}

// ─────────────────────────────────────────────
// defineAsync — Lazy Component Loading
// ─────────────────────────────────────────────

export interface AsyncComponentOptions {
  /** Loader function that returns a Promise resolving to a ComponentDefinition */
  loader: () => Promise<ComponentDefinition<any>>;
  /** Optional: render loading state HTML */
  loading?: () => string;
  /** Optional: render error state HTML */
  error?: (err: Error) => string;
  /** Optional: timeout in ms before showing error (default: 30000) */
  timeout?: number;
}

/**
 * Define a lazily-loaded component.
 *
 * ```ts
 * const HeavyEditor = defineAsync({
 *   loader: () => import('./editor').then(m => m.Editor),
 *   loading: () => '<div class="skeleton">Loading...</div>',
 *   error: (err) => `<div class="error">Failed: ${err.message}</div>`,
 *   timeout: 5000,
 * });
 *
 * HeavyEditor.mount($('#editor'));
 * ```
 */
export function defineAsync(options: AsyncComponentOptions): ComponentDefinition<{}> {
  return {
    name: `async-${++_uidSeq}`,
    mount($root, initialProps) {
      const ctx = new ComponentContext<{}>($root, uid('async'));

      if (options.loading) {
        $root.html(options.loading());
      }

      let timedOut = false;
      let mounted: ComponentInstance<any> | null = null;

      const timeoutMs = options.timeout ?? 30000;
      const timer = setTimeout(() => {
        timedOut = true;
        if (!mounted && options.error) {
          $root.html(options.error(new Error('Component load timed out')));
        }
      }, timeoutMs);

      options.loader().then(
        (def) => {
          clearTimeout(timer);
          if (timedOut) return;
          $root.empty();
          mounted = def.mount($root, initialProps);
        },
        (err) => {
          clearTimeout(timer);
          if (timedOut) return;
          const error = err instanceof Error ? err : new Error(String(err));
          if (options.error) {
            $root.html(options.error(error));
          } else {
            console.error(`[JQC] Async component failed to load:`, error);
          }
        },
      );

      return {
        ctx,
        getState: () => ({} as {}),
        destroy: () => {
          clearTimeout(timer);
          mounted?.destroy();
          ctx._destroy();
        },
        on: (event, fn) => ctx.listen(event, fn),
        setProps: (patch) => mounted?.setProps?.(patch),
      };
    },
  };
}

// ─────────────────────────────────────────────
// Built-in Middleware
// ─────────────────────────────────────────────

/** Logs all state changes and lifecycle events */
export function logger<S extends object>(label?: string): Middleware<S> {
  return {
    name: 'logger',
    priority: 0,
    beforeSetup(ctx) {
      const tag = label ?? ctx.uid;
      for (const hook of ['beforeMount', 'mounted', 'beforeUpdate', 'updated', 'beforeDestroy', 'destroyed'] as LifecycleHook[]) {
        ctx.hook(hook, () => console.log(`%c[${tag}] ${hook}`, 'color: #888'));
      }
    },
    onStateChange(prev, patch, ctx) {
      const tag = label ?? ctx.uid;
      console.group(`%c[${tag}] setState`, 'color: #2196F3');
      console.log('prev:', prev);
      console.log('patch:', patch);
      console.log('next:', { ...prev, ...patch });
      console.groupEnd();
      return patch;
    },
  };
}

/** Auto-saves and restores template-mode state to localStorage */
export function persist<S extends object>(storageKey: string): Middleware<S> {
  return {
    name: 'persist',
    priority: 10,
    afterSetup(ctx) {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) ctx.setState(JSON.parse(saved));
      } catch { /* ignore */ }
      ctx.hook('updated', () => {
        try { localStorage.setItem(storageKey, JSON.stringify(ctx.state)); }
        catch { /* ignore */ }
      });
    },
  };
}

/** Adds undo/redo to template-mode components via ctx.emit('undo'/'redo') */
export function undoable<S extends object>(maxHistory = 50): Middleware<S> {
  return {
    name: 'undoable',
    priority: 20,
    afterSetup(ctx) {
      const past: S[] = [];
      const future: S[] = [];
      let isUndoing = false;

      ctx.hook('beforeUpdate', () => {
        if (isUndoing) return;
        past.push({ ...ctx.state });
        if (past.length > maxHistory) past.shift();
        future.length = 0;
      });

      ctx.listen('undo', () => {
        const prev = past.pop();
        if (!prev) return;
        isUndoing = true;
        future.push({ ...ctx.state });
        ctx.setState(prev);
        isUndoing = false;
      });

      ctx.listen('redo', () => {
        const next = future.pop();
        if (!next) return;
        isUndoing = true;
        past.push({ ...ctx.state });
        ctx.setState(next);
        isUndoing = false;
      });
    },
  };
}

/** Debounces template re-renders by the given ms */
export function debounceRender<S extends object>(ms: number): Middleware<S> {
  return {
    name: 'debounce-render',
    priority: 50,
    afterSetup(ctx) {
      let timer: ReturnType<typeof setTimeout>;
      const origForceUpdate = ctx.forceUpdate.bind(ctx);
      ctx.forceUpdate = () => {
        clearTimeout(timer);
        timer = setTimeout(origForceUpdate, ms);
      };
    },
  };
}

/** Validates state against a schema before applying. Rejects invalid patches. */
export function validate<S extends object>(
  validator: (state: S) => true | string,
): Middleware<S> {
  return {
    name: 'validate',
    priority: 5,
    onStateChange(prev, patch, ctx) {
      const candidate = { ...prev, ...patch };
      const result = validator(candidate as S);
      if (result !== true) {
        console.warn(`[JQC:${ctx.uid}] Validation failed: ${result}`);
        return {}; // reject the patch
      }
      return patch;
    },
  };
}
