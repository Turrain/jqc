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

import { Signal, Computed, signal, effect, batch, type ReactiveEffect } from './reactivity';
import { type ComponentContext, _contextMap, _findContext } from './core';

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
// ScopeContext — lifecycle, provide/inject, $dispatch for Tier 2
// ─────────────────────────────────────────────

/** Maps scope elements to their instance data for $parent lookup and auto-cleanup */
export const _scopeInstances = new WeakMap<HTMLElement, { instance: AttachInstance; ctx: ScopeContext | null }>();

/**
 * Context object passed as 4th arg to Tier 2 scope factories.
 * Provides lifecycle hooks, provide/inject, $dispatch, and $parent access.
 */
export class ScopeContext {
  private _el: HTMLElement;
  private _mountCallbacks: Array<() => void | (() => void)> = [];
  private _destroyCallbacks: Array<() => void> = [];
  private _mountCleanups: Array<() => void> = [];

  constructor(el: HTMLElement) {
    this._el = el;
  }

  /**
   * Register a callback to run after the scope is mounted (directives processed).
   * Return a cleanup function to run on destroy.
   */
  onMount(fn: () => void | (() => void)): void {
    this._mountCallbacks.push(fn);
  }

  /** Register a callback to run when the scope is destroyed. */
  onDestroy(fn: () => void): void {
    this._destroyCallbacks.push(fn);
  }

  /**
   * Provide a value to descendant scopes via DOM tree walk.
   * Reuses the same context map as Tier 3 components.
   */
  provide<T>(key: symbol | string, value: T): void {
    if (!_contextMap.has(this._el)) _contextMap.set(this._el, new Map());
    _contextMap.get(this._el)!.set(key, value);
  }

  /**
   * Inject a value from an ancestor scope or component.
   * Walks up the DOM tree looking for a provider.
   */
  inject<T>(key: symbol | string, fallback?: T): T {
    // Start from parent to avoid finding own provides
    const found = _findContext(this._el.parentElement ?? this._el, key);
    return found !== undefined ? found : (fallback as T);
  }

  /**
   * Dispatch a DOM CustomEvent that bubbles up to parent scopes.
   * Parent scopes catch it with `data-on:eventName="handler"`.
   */
  $dispatch(name: string, detail?: any): void {
    this._el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  }

  /**
   * Access the nearest ancestor scope instance, or null.
   * Live getter — walks the DOM on each access.
   */
  get $parent(): Scope | null {
    let current = this._el.parentElement;
    while (current) {
      const entry = _scopeInstances.get(current);
      if (entry) return entry.instance.scope;
      current = current.parentElement;
    }
    return null;
  }

  /** @internal — fire all onMount callbacks */
  _fireMounted(): void {
    for (const fn of this._mountCallbacks) {
      try {
        const cleanup = fn();
        if (typeof cleanup === 'function') {
          this._mountCleanups.push(cleanup);
        }
      } catch (e) {
        console.error('[JQC] ScopeContext.onMount error:', e);
      }
    }
  }

  /** @internal — fire all onDestroy callbacks + mount cleanups */
  _fireDestroy(): void {
    for (const cleanup of this._mountCleanups) {
      try { cleanup(); } catch (e) { console.error('[JQC] ScopeContext mount cleanup error:', e); }
    }
    this._mountCleanups = [];
    for (const fn of this._destroyCallbacks) {
      try { fn(); } catch (e) { console.error('[JQC] ScopeContext.onDestroy error:', e); }
    }
    this._destroyCallbacks = [];
    // Clean up context map
    _contextMap.delete(this._el);
  }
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
/** Property names blocked in dot-path resolution (prototype chain escape prevention) */
const _blockedResolveProps = new Set([
  'constructor', '__proto__', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);

function resolve(scope: Scope, expr: string): any {
  const parts = expr.split('.');
  let current: any = scope;

  for (const part of parts) {
    if (current == null) return undefined;
    // Block dangerous property traversal
    if (_blockedResolveProps.has(part)) return undefined;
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
    if (_blockedResolveProps.has(part)) return undefined;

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
// Expression evaluation — AST-validated sandbox
// ─────────────────────────────────────────────

import * as acorn from 'acorn';

const _exprCache = new Map<string, Function | null>(); // null = plain identifier
const _identifierRe = /^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*)*$/;

// ── Layer 1: AST validation — only allow safe node types ──

/** Property names that must never be accessed (blocks all prototype chain escapes) */
const _dangerousProps = new Set([
  'constructor', '__proto__', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);

/** Global identifiers that are always blocked */
const _dangerousGlobals = new Set([
  'eval', 'Function', 'globalThis', 'window', 'self', 'global',
  'document', 'fetch', 'XMLHttpRequest', 'WebSocket',
  'importScripts', 'process', 'require', 'module', 'exports',
  'setTimeout', 'setInterval', 'requestAnimationFrame',
  'localStorage', 'sessionStorage', 'indexedDB',
  'navigator', 'location', 'history', 'alert', 'confirm', 'prompt',
  'Proxy', 'Reflect',
]);

/**
 * Validate an AST node tree. Returns false if any unsafe pattern is found.
 * This catches everything regex misses: runtime string concat for property
 * names, computed property access, import(), generators, async, etc.
 */
function _validateNode(node: acorn.AnyNode): boolean {
  switch (node.type) {
    // ── Always safe ──
    case 'Literal':
    case 'Identifier':
      // Block dangerous global names
      if (node.type === 'Identifier' && _dangerousGlobals.has((node as any).name)) return false;
      return true;

    case 'TemplateLiteral':
      return (node as any).expressions.every(_validateNode);

    // ── Expressions ──
    case 'BinaryExpression':
    case 'LogicalExpression':
      return _validateNode((node as any).left) && _validateNode((node as any).right);

    case 'UnaryExpression':
      return _validateNode((node as any).argument);

    case 'ConditionalExpression':
      return _validateNode((node as any).test) && _validateNode((node as any).consequent) && _validateNode((node as any).alternate);

    case 'MemberExpression': {
      const mem = node as any;
      if (mem.computed) {
        // Allow numeric literal: arr[0]
        if (mem.property.type === 'Literal' && typeof mem.property.value === 'number') {
          return _validateNode(mem.object);
        }
        // Allow string literal (but block dangerous property names): obj['name']
        if (mem.property.type === 'Literal' && typeof mem.property.value === 'string') {
          if (_dangerousProps.has(mem.property.value)) return false;
          return _validateNode(mem.object);
        }
        // Allow simple identifiers: obj[key], row[col.key]
        if (mem.property.type === 'Identifier' && !_dangerousGlobals.has(mem.property.name)) {
          return _validateNode(mem.object);
        }
        // Allow member expressions as key: row[col.key]
        if (mem.property.type === 'MemberExpression') {
          return _validateNode(mem.object) && _validateNode(mem.property);
        }
        // Block everything else (string concat, function calls, etc.)
        return false;
      }
      // Static property access: block dangerous names
      if (mem.property.type === 'Identifier' && _dangerousProps.has(mem.property.name)) return false;
      return _validateNode(mem.object);
    }

    case 'CallExpression': {
      const call = node as any;
      // Block import()
      if (call.callee.type === 'ImportExpression' || (call.callee.type === 'Identifier' && call.callee.name === 'import')) return false;
      return _validateNode(call.callee) && call.arguments.every(_validateNode);
    }

    case 'ArrayExpression':
      return (node as any).elements.every((el: any) => !el || _validateNode(el));

    case 'ObjectExpression':
      return (node as any).properties.every((p: any) => {
        if (p.type === 'SpreadElement') return _validateNode(p.argument);
        // Block computed keys in object literals
        if (p.computed) return false;
        // Block dangerous property names in object literals
        if (p.key.type === 'Identifier' && _dangerousProps.has(p.key.name)) return false;
        return _validateNode(p.value);
      });

    case 'SpreadElement':
      return _validateNode((node as any).argument);

    case 'ArrowFunctionExpression':
      return false; // Block arrow functions — no lambda creation in expressions

    case 'FunctionExpression':
    case 'FunctionDeclaration':
      return false; // Block function creation

    case 'ClassExpression':
    case 'ClassDeclaration':
      return false; // Block class creation

    // ── Statements (for evaluateStatement) ──
    case 'ExpressionStatement':
      return _validateNode((node as any).expression);

    case 'AssignmentExpression':
      return _validateNode((node as any).left) && _validateNode((node as any).right);

    case 'UpdateExpression':
      return _validateNode((node as any).argument);

    case 'SequenceExpression':
      return (node as any).expressions.every(_validateNode);

    case 'Program':
      return (node as any).body.every(_validateNode);

    // ── Block everything else ──
    // This includes: ImportExpression, YieldExpression, AwaitExpression,
    // NewExpression, TaggedTemplateExpression, MetaProperty, ChainExpression
    // with unsafe patterns, ForStatement, WhileStatement, etc.
    default:
      return false;
  }
}

/**
 * Parse and validate an expression. Returns true only if the AST
 * contains no dangerous patterns. Cached per expression string.
 */
const _safetyCache = new Map<string, boolean>();

function _isSafeExpr(expr: string, isStatement = false): boolean {
  const key = isStatement ? `__s__${expr}` : expr;
  let result = _safetyCache.get(key);
  if (result !== undefined) return result;

  try {
    const ast = acorn.parse(
      isStatement ? expr : `(${expr})`,
      { ecmaVersion: 2020, sourceType: 'script' },
    );
    result = _validateNode(ast);
  } catch {
    result = false; // parse error = not safe
  }

  if (!result) console.warn(`[JQC] Blocked unsafe expression: "${expr}"`);
  _safetyCache.set(key, result);
  return result;
}

/**
 * Evaluate a JavaScript expression against a reactive scope.
 * Fast-paths plain identifiers (backward compatible).
 *
 * Security: 3-layer defense
 *   Layer 1 — AST validation: parse expression, walk tree, reject unsafe node types.
 *             Catches runtime string concat, computed property access, import(),
 *             function creation, generators, async, new expressions.
 *   Layer 2 — Scope proxy: blocks dangerous property names, traps all lookups,
 *             whitelists safe globals only.
 *   Layer 3 — Return value wrapping: objects from scope are wrapped in defensive
 *             proxies that block prototype chain walking.
 */
function evaluate(scope: Scope, expr: string, proxy?: any): any {
  let cached = _exprCache.get(expr);
  if (cached === undefined) {
    if (_identifierRe.test(expr)) {
      _exprCache.set(expr, null);
      return resolve(scope, expr);
    }
    if (!_isSafeExpr(expr)) {
      _exprCache.set(expr, null);
      return undefined;
    }
    try {
      cached = new Function('$scope', `with($scope){return(${expr})}`);
    } catch (e) {
      console.warn(`[JQC] Invalid expression: "${expr}"`, e);
      _exprCache.set(expr, null);
      return undefined;
    }
    _exprCache.set(expr, cached);
    return cached(proxy ?? createScopeProxy(scope));
  }
  if (cached === null) return resolve(scope, expr);
  return cached(proxy ?? createScopeProxy(scope));
}

/**
 * Evaluate an expression as a statement (for event handlers).
 */
function evaluateStatement(scope: Scope, expr: string, proxy?: any, event?: JQuery.Event, el?: HTMLElement): void {
  const key = `__stmt__${expr}`;
  let fn = _exprCache.get(key);
  if (!fn) {
    if (!_isSafeExpr(expr, true)) return;
    try {
      fn = new Function('$scope', '$event', '$el', `with($scope){${expr}}`);
    } catch (e) {
      console.warn(`[JQC] Invalid statement: "${expr}"`, e);
      return;
    }
    _exprCache.set(key, fn);
  }
  try {
    fn(proxy ?? createScopeProxy(scope), event, el);
  } catch (e) {
    console.error(`[JQC] Statement error: "${expr}"`, e);
  }
}

const _proxyCache = new WeakMap<Scope, any>();

/**
 * Create a Proxy that auto-unwraps Signal/Computed on read and auto-wraps on write.
 * Cached per scope — one proxy instance shared across all directives.
 */
function createScopeProxy(scope: Scope, extras?: Record<string, any>): any {
  if (!extras) {
    let cached = _proxyCache.get(scope);
    if (cached) return cached;
    cached = _buildProxy(scope);
    _proxyCache.set(scope, cached);
    return cached;
  }
  // With extras (magic props) — can't cache, but rare (only processScope)
  return _buildProxy(scope, extras);
}

// ── Layer 2: Proxy-level defense ──

// Globals that expressions are allowed to access (safe, side-effect-free)
const _allowedGlobals = new Set([
  'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
  'isNaN', 'isFinite', 'parseInt', 'parseFloat',
  'Number', 'String', 'Boolean', 'JSON',
  'Math', 'Date', 'RegExp', 'Map', 'Set',
  'console',
  'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent',
]);

// Safe subsets of Object and Array — blocks defineProperty, setPrototypeOf, etc.
const _safeObject = Object.freeze({
  keys: Object.keys,
  values: Object.values,
  entries: Object.entries,
  assign: Object.assign,
  freeze: Object.freeze,
  fromEntries: Object.fromEntries,
  is: Object.is,
});

const _safeArray = Object.freeze({
  isArray: Array.isArray,
  from: Array.from,
  of: Array.of,
});

const _restrictedGlobals: Record<string, any> = {
  Object: _safeObject,
  Array: _safeArray,
};

// Property names that must never be resolved — blocks prototype chain escapes
const _blockedProps = new Set([
  'constructor', '__proto__', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
  'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable',
  'toLocaleString', 'valueOf', 'toString',
]);

/**
 * Wrap a value returned from scope to prevent prototype chain walking.
 * Objects and functions get a defensive proxy; primitives pass through.
 */
function _safeWrap(val: any): any {
  if (val === null || val === undefined) return val;
  const t = typeof val;
  if (t !== 'object' && t !== 'function') return val;
  // Arrays: allow index access and safe methods, block prototype escape
  if (Array.isArray(val)) return _wrapArray(val);
  // Objects: wrap with property blocker
  return _wrapObject(val);
}

function _wrapObject(obj: any): any {
  return new Proxy(obj, {
    get(target, prop: string) {
      if (typeof prop === 'symbol') return target[prop];
      if (_blockedProps.has(prop)) return undefined;
      const val = target[prop];
      // Recursively wrap nested objects
      if (val !== null && typeof val === 'object') return _safeWrap(val);
      return val;
    },
  });
}

const _safeArrayMethods = new Set([
  'length', 'at', 'concat', 'entries', 'every', 'filter', 'find', 'findIndex',
  'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'keys',
  'lastIndexOf', 'map', 'reduce', 'reduceRight', 'reverse', 'slice',
  'some', 'sort', 'splice', 'values', 'push', 'pop', 'shift', 'unshift',
]);

function _wrapArray(arr: any[]): any {
  return new Proxy(arr, {
    get(target, prop: string) {
      if (typeof prop === 'symbol') return target[prop];
      if (_blockedProps.has(prop)) return undefined;
      // Allow numeric indices
      const idx = Number(prop);
      if (!isNaN(idx)) {
        const val = target[idx];
        if (val !== null && typeof val === 'object') return _safeWrap(val);
        return val;
      }
      // Allow safe array methods and length
      if (_safeArrayMethods.has(prop)) return target[prop];
      return undefined;
    },
  });
}

function _buildProxy(scope: Scope, extras?: Record<string, any>): any {
  return new Proxy(scope, {
    get(target, prop: string | symbol) {
      // Block Symbol.unscopables — prevents with() from bypassing proxy
      if (prop === Symbol.unscopables) return undefined;
      // Other symbols — pass through
      if (typeof prop === 'symbol') return (target as any)[prop];
      // Layer 2: block dangerous property names
      if (_blockedProps.has(prop)) return undefined;
      // Magic properties
      if (extras && prop in extras) return extras[prop];
      // Scope properties — unwrap signals, wrap objects for safety
      if (prop in target) {
        const val = target[prop];
        if (val instanceof Signal || val instanceof Computed) {
          const unwrapped = val.value;
          // Wrap objects to prevent .constructor chain escape
          if (unwrapped !== null && typeof unwrapped === 'object') return _safeWrap(unwrapped);
          return unwrapped;
        }
        // Functions are returned as-is (scope methods)
        if (typeof val === 'function') return val;
        // Wrap plain objects
        if (val !== null && typeof val === 'object') return _safeWrap(val);
        return val;
      }
      // Restricted globals (safe subsets of Object/Array)
      if (prop in _restrictedGlobals) return _restrictedGlobals[prop];
      // Allowed globals (Math, JSON, console, etc.)
      if (_allowedGlobals.has(prop)) return (globalThis as any)[prop];
      // Block everything else
      return undefined;
    },
    set(target, prop: string, value) {
      if (_blockedProps.has(prop)) return false; // reject dangerous sets
      // Only allow setting properties that already exist on the scope
      if (!(prop in target)) return false;
      const existing = target[prop];
      if (existing instanceof Signal && !(existing instanceof Computed)) {
        existing.value = value;
        return true;
      }
      target[prop] = value;
      return true;
    },
    has(_target, prop) {
      // Trap ALL property lookups inside with() — forces them through get()
      // EXCEPT $event and $el which are function parameters in evaluateStatement
      if (typeof prop === 'symbol') return false;
      if (prop === '$event' || prop === '$el') return false;
      return true;
    },
  });
}

// ─────────────────────────────────────────────
// Built-in directive processors
// ─────────────────────────────────────────────

const directives: Record<string, DirectiveProcessor> = {
  text($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.text(evaluate(scope, expression, proxy) ?? ''); }),
    );
  },

  /**
   * WARNING: data-html renders raw HTML. Only use with trusted content.
   * For user-supplied content, use data-text (auto-escaped via jQuery .text()).
   */
  html($el, { expression }, scope, disposeList) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn(`[JQC] data-html="${expression}" renders raw HTML. Ensure content is trusted to prevent XSS.`);
    }
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.html(evaluate(scope, expression, proxy) ?? ''); }),
    );
  },

  show($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    const hasTransition = $el[0]?.hasAttribute('data-transition') ||
      Array.from($el[0]?.attributes ?? []).some(a => a.name.startsWith('data-transition:'));

    if (!hasTransition) {
      // Simple toggle (existing behavior)
      disposeList.push(
        effect(() => { $el.toggle(!!evaluate(scope, expression, proxy)); }),
      );
      return;
    }

    // Transition-aware show/hide
    const getTransitionClasses = (phase: 'enter' | 'leave') => {
      const base = $el.attr(`data-transition:${phase}`) || '';
      const start = $el.attr(`data-transition:${phase}-start`) || '';
      const end = $el.attr(`data-transition:${phase}-end`) || '';

      // Default transition if bare data-transition with no custom classes
      if (!base && !start && !end && $el[0]?.hasAttribute('data-transition')) {
        return phase === 'enter'
          ? { base: 'transition ease-out duration-150', start: 'opacity-0 scale-95', end: 'opacity-100 scale-100' }
          : { base: 'transition ease-in duration-100', start: 'opacity-100 scale-100', end: 'opacity-0 scale-95' };
      }
      return { base, start, end };
    };

    let isShown = false;
    let transitioning = false;

    disposeList.push(
      effect(() => {
        const shouldShow = !!evaluate(scope, expression, proxy);
        if (shouldShow === isShown) return;
        isShown = shouldShow;

        if (shouldShow) {
          const { base, start, end } = getTransitionClasses('enter');
          $el.show();
          $el.addClass(`${base} ${start}`.trim());
          void $el[0]!.offsetHeight; // force reflow
          $el.removeClass(start).addClass(end);
          transitioning = true;
          $el.one('transitionend', () => {
            $el.removeClass(`${base} ${end}`.trim());
            transitioning = false;
          });
          setTimeout(() => { if (transitioning) { $el.removeClass(`${base} ${end}`.trim()); transitioning = false; } }, 5000);
        } else {
          const { base, start, end } = getTransitionClasses('leave');
          $el.addClass(`${base} ${start}`.trim());
          void $el[0]!.offsetHeight;
          $el.removeClass(start).addClass(end);
          transitioning = true;
          $el.one('transitionend', () => {
            $el.hide().removeClass(`${base} ${end}`.trim());
            transitioning = false;
          });
          setTimeout(() => { if (transitioning) { $el.hide().removeClass(`${base} ${end}`.trim()); transitioning = false; } }, 5000);
        }
      }),
    );
  },

  hide($el, { expression }, scope, disposeList) {
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.toggle(!evaluate(scope, expression, proxy)); }),
    );
  },

  class($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.toggleClass(arg, !!evaluate(scope, expression, proxy)); }),
    );
  },

  attr($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => {
        const val = evaluate(scope, expression, proxy);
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
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.prop(arg, evaluate(scope, expression, proxy)); }),
    );
  },

  css($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;
    const prop = arg.replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
    const proxy = createScopeProxy(scope);
    disposeList.push(
      effect(() => { $el.css(prop, evaluate(scope, expression, proxy)); }),
    );
  },

  val($el, { expression, arg }, scope, disposeList) {
    // Parse modifiers from arg: val.lazy, val.debounce.300, val.number, val.trim
    const modifiers = arg ? arg.split('.') : [];
    const isLazy = modifiers.includes('lazy');
    const isTrim = modifiers.includes('trim');
    const isNumber = modifiers.includes('number');
    const debounceIdx = modifiers.indexOf('debounce');
    const debounceMs = debounceIdx >= 0 ? parseInt(modifiers[debounceIdx + 1] || '250', 10) : 0;

    const target = scope[expression];
    const proxy = createScopeProxy(scope);

    // Signal → DOM
    disposeList.push(
      effect(() => {
        const val = evaluate(scope, expression, proxy);
        if ($el.val() !== String(val)) {
          $el.val(val ?? '');
        }
      }),
    );

    // DOM → Signal (if writable signal)
    if (target instanceof Signal && !(target instanceof Computed)) {
      const events = isLazy ? 'change' : 'input change';
      let debounceTimer: ReturnType<typeof setTimeout> | undefined;

      const handler = function (this: HTMLElement) {
        const doUpdate = () => {
          let val: any = $(this).val();
          const inputType = $(this).attr('type');
          if (inputType === 'number' || inputType === 'range' || isNumber) {
            val = Number(val);
          } else if ($(this).is('[type="checkbox"]')) {
            val = (this as HTMLInputElement).checked;
          } else if (typeof val === 'string' && isTrim) {
            val = val.trim();
          }
          target.value = val;
        };

        if (debounceMs > 0) {
          clearTimeout(debounceTimer);
          debounceTimer = setTimeout(doUpdate, debounceMs);
        } else {
          doUpdate();
        }
      };

      $el.on(events, handler);
      disposeList.push(() => {
        $el.off(events, handler);
        if (debounceTimer) clearTimeout(debounceTimer);
      });
    }
  },

  on($el, { arg, expression }, scope, disposeList) {
    if (!arg) return;

    // Parse modifiers: data-on:click.prevent.debounce.300="handler"
    const parts = arg.split('.');
    const eventName = parts[0];
    const modifiers = parts.slice(1);

    // Key modifier map
    const keyMap: Record<string, string> = {
      enter: 'Enter', escape: 'Escape', space: ' ', tab: 'Tab',
      'arrow-up': 'ArrowUp', 'arrow-down': 'ArrowDown',
      'arrow-left': 'ArrowLeft', 'arrow-right': 'ArrowRight',
      backspace: 'Backspace', delete: 'Delete',
    };

    // Check for debounce/throttle with ms value
    let debounceMs = 0;
    let throttleMs = 0;
    for (let i = 0; i < modifiers.length; i++) {
      if (modifiers[i] === 'debounce') {
        debounceMs = parseInt(modifiers[i + 1] || '250', 10);
        if (!isNaN(debounceMs)) modifiers.splice(i + 1, 1); // remove the ms value
      }
      if (modifiers[i] === 'throttle') {
        throttleMs = parseInt(modifiers[i + 1] || '250', 10);
        if (!isNaN(throttleMs)) modifiers.splice(i + 1, 1);
      }
    }

    const proxy = createScopeProxy(scope);

    // Try to resolve as method first, fallback to statement evaluation
    const method = resolveMethod(scope, expression);

    let coreHandler = function (this: HTMLElement, e: JQuery.Event) {
      // Key modifiers — only check for keyboard events
      if (e.type === 'keydown' || e.type === 'keyup' || e.type === 'keypress') {
        for (const mod of modifiers) {
          if (mod in keyMap) {
            const origEvent = (e as any).originalEvent as KeyboardEvent | undefined;
            if (origEvent?.key !== keyMap[mod]) return;
          }
        }
        // Modifier key checks
        if (modifiers.includes('shift') && !e.shiftKey) return;
        if (modifiers.includes('ctrl') && !e.ctrlKey) return;
        if (modifiers.includes('alt') && !e.altKey) return;
        if (modifiers.includes('meta') && !e.metaKey) return;
      }

      if (modifiers.includes('prevent')) e.preventDefault();
      if (modifiers.includes('stop')) e.stopPropagation();
      if (modifiers.includes('self') && (e as any).target !== this) return;

      if (method) {
        method.call(scope, e, this);
      } else {
        evaluateStatement(scope, expression, proxy, e, this);
      }
    };

    // Wrap with debounce
    if (debounceMs > 0) {
      let timer: ReturnType<typeof setTimeout>;
      const original = coreHandler;
      coreHandler = function (this: HTMLElement, e: JQuery.Event) {
        clearTimeout(timer);
        const el = this;
        const evt = e;
        timer = setTimeout(() => original.call(el, evt), debounceMs);
      };
    }

    // Wrap with throttle
    if (throttleMs > 0) {
      let lastRun = 0;
      const original = coreHandler;
      coreHandler = function (this: HTMLElement, e: JQuery.Event) {
        const now = Date.now();
        if (now - lastRun >= throttleMs) {
          lastRun = now;
          original.call(this, e);
        }
      };
    }

    // Determine event target
    let $target: JQuery = $el;
    if (modifiers.includes('window')) $target = $(window as any);
    else if (modifiers.includes('document')) $target = $(document as any);

    // Outside modifier
    if (modifiers.includes('outside')) {
      const outsideHandler = (e: JQuery.Event) => {
        if (!$el[0]?.contains((e as any).target as Node)) {
          coreHandler.call($el[0]!, e);
        }
      };
      $(document).on(eventName, outsideHandler);
      disposeList.push(() => $(document).off(eventName, outsideHandler));
      return;
    }

    $target.on(eventName, coreHandler);
    disposeList.push(() => $target.off(eventName, coreHandler));

    // Once modifier: auto-remove after first trigger
    if (modifiers.includes('once')) {
      const origHandler = coreHandler;
      const onceWrapper = function (this: HTMLElement, e: JQuery.Event) {
        origHandler.call(this, e);
        $target.off(eventName, onceWrapper);
      };
      $target.off(eventName, coreHandler);
      $target.on(eventName, onceWrapper);
      disposeList.push(() => $target.off(eventName, onceWrapper));
    }
  },

  ref() {
    // refs are collected separately
  },

  if($el, { expression }, scope, disposeList) {
    // data-if must be on a <template> element
    const el = $el[0];
    if (!el || !(el instanceof HTMLTemplateElement)) {
      console.warn(`[JQC] data-if must be on a <template> element`);
      return;
    }

    const template = el;
    let $rendered: JQuery | null = null;
    let childDisposers: Array<() => void> = [];
    const proxy = createScopeProxy(scope);
    const $placeholder = $(document.createComment(`jqc-if: ${expression}`));
    $el.before($placeholder);
    $el.remove(); // remove the <template> from DOM

    disposeList.push(
      effect(() => {
        const value = evaluate(scope, expression, proxy);
        if (value) {
          if (!$rendered) {
            // Clone template content and insert
            const fragment = template.content.cloneNode(true) as DocumentFragment;
            $rendered = $(fragment.children as unknown as HTMLElement[]);
            $placeholder.after($rendered);
            // Process directives on the newly inserted elements
            $rendered.each(function () {
              processElRecursive($(this), scope, childDisposers);
            });
          }
        } else {
          if ($rendered) {
            // Dispose child directives and remove from DOM
            for (const d of childDisposers) d();
            childDisposers = [];
            $rendered.remove();
            $rendered = null;
          }
        }
      }),
    );

    disposeList.push(() => {
      for (const d of childDisposers) d();
      $rendered?.remove();
      $placeholder.remove();
    });
  },

  for($el, { expression }, scope, disposeList) {
    const el = $el[0];

    // Parse "item in items" or "(item, index) in items"
    const forMatch = expression.match(/^\(?(\w+)(?:\s*,\s*(\w+))?\)?\s+in\s+(.+)$/);
    if (!forMatch) {
      console.warn(`[JQC] Invalid data-for expression: "${expression}"`);
      return;
    }

    const [, itemVar, indexVar, iterableExpr] = forMatch;

    // SECURITY: block dangerous loop variable names
    if (_dangerousProps.has(itemVar) || (indexVar && _dangerousProps.has(indexVar))) {
      console.warn(`[JQC] data-for: blocked dangerous variable name in "${expression}"`);
      return;
    }
    const keyExpr = $el.attr('data-key') || null;

    // Two modes:
    //   1. <template data-for="..."> — clones template content (original behavior)
    //   2. <tr data-for="..."> — clones the element itself (works inside <table>)
    const isTemplate = el instanceof HTMLTemplateElement;

    // Create a cloning function based on mode
    let cloneItem: () => JQuery;
    if (isTemplate) {
      const template = el as HTMLTemplateElement;
      cloneItem = () => {
        const fragment = template.content.cloneNode(true) as DocumentFragment;
        return $(fragment.children as unknown as HTMLElement[]);
      };
    } else {
      // Clone the element itself — strip data-for/data-key to prevent re-processing
      const tpl = el.cloneNode(true) as HTMLElement;
      tpl.removeAttribute('data-for');
      tpl.removeAttribute('data-key');
      cloneItem = () => $(tpl.cloneNode(true) as HTMLElement);
    }

    const $placeholder = $(document.createComment(`jqc-for: ${expression}`));
    $el.before($placeholder);
    $el.remove();

    // ── Per-item signal-based tracking ──
    // Each item gets signals for its value and index. Bindings are created once
    // per item and auto-react to signal changes — never recreated.
    interface ForItem {
      key: any;
      $el: JQuery;
      disposers: Array<() => void>;
      itemSignal: Signal<any>;
      indexSignal: Signal<number>;
    }
    let tracked: ForItem[] = [];
    const proxy = createScopeProxy(scope);

    /** Create a new ForItem: clone template, create signals, wire bindings once. */
    function createItem(item: any, index: number, key: any): ForItem {
      const $item = cloneItem();
      const itemSignal = signal(item);
      const indexSignal = signal(index);
      const childScope: Scope = { ...scope, [itemVar]: itemSignal };
      if (indexVar) childScope[indexVar] = indexSignal;
      const disposers: Array<() => void> = [];
      $item.each(function () {
        processElRecursive($(this), childScope, disposers);
      });
      return { key, $el: $item, disposers, itemSignal, indexSignal };
    }

    /** Evaluate key for an item using a temporary plain scope (no signal tracking). */
    function evalKey(item: any, index: number): any {
      if (!keyExpr) return index;
      const tmpScope: Record<string, any> = { ...scope, [itemVar]: item };
      if (indexVar) tmpScope[indexVar] = index;
      return evaluate(tmpScope, keyExpr);
    }

    disposeList.push(
      effect(() => {
        const items: any[] = evaluate(scope, iterableExpr, proxy) ?? [];
        const newLen = items.length;
        const oldLen = tracked.length;

        // Fast path: empty list
        if (newLen === 0) {
          for (const t of tracked) {
            for (const d of t.disposers) d();
            t.$el.remove();
          }
          tracked = [];
          return;
        }

        // Compute new keys
        const newKeys = items.map((item, i) => evalKey(item, i));

        // ── Head/tail reconciliation (Lit-style) ──
        // Matches common mutations (append, prepend, remove, single insert)
        // in O(prefix + suffix) before falling back to Map-based matching.
        //
        // Signal writes are batched to prevent nested _propagate calls from
        // corrupting the shared _notifyBuf during the parent propagation pass.

        let oldHead = 0, oldTail = oldLen - 1;
        let newHead = 0, newTail = newLen - 1;
        const result: (ForItem | null)[] = new Array(newLen).fill(null);

        batch(() => {
          // Phase 1: Scan matching prefix (head-to-head)
          while (oldHead <= oldTail && newHead <= newTail && tracked[oldHead].key === newKeys[newHead]) {
            const entry = tracked[oldHead];
            entry.itemSignal.value = items[newHead];
            entry.indexSignal.value = newHead;
            entry.key = newKeys[newHead];
            result[newHead] = entry;
            oldHead++;
            newHead++;
          }

          // Phase 2: Scan matching suffix (tail-to-tail)
          while (oldHead <= oldTail && newHead <= newTail && tracked[oldTail].key === newKeys[newTail]) {
            const entry = tracked[oldTail];
            entry.itemSignal.value = items[newTail];
            entry.indexSignal.value = newTail;
            entry.key = newKeys[newTail];
            result[newTail] = entry;
            oldTail--;
            newTail--;
          }

          // Phase 3: Map-based matching for the remaining middle section
          if (oldHead <= oldTail || newHead <= newTail) {
            // Build map of remaining old keys → ForItem
            const oldKeyMap = new Map<any, ForItem>();
            for (let i = oldHead; i <= oldTail; i++) {
              oldKeyMap.set(tracked[i].key, tracked[i]);
            }

            // Match new items against old by key
            for (let i = newHead; i <= newTail; i++) {
              const k = newKeys[i];
              const existing = oldKeyMap.get(k);
              if (existing) {
                existing.itemSignal.value = items[i];
                existing.indexSignal.value = i;
                existing.key = k;
                result[i] = existing;
                oldKeyMap.delete(k);
              } else {
                // New item — clone, create signals, wire bindings
                result[i] = createItem(items[i], i, k);
              }
            }

            // Dispose unmatched old items
            for (const orphan of oldKeyMap.values()) {
              for (const d of orphan.disposers) d();
              orphan.$el.remove();
            }
          }
        }); // batch end — all item signal effects flush here

        // ── DOM reorder — only move nodes that are out of position ──
        let $lastEl: JQuery = $placeholder;
        for (let i = 0; i < newLen; i++) {
          const entry = result[i]!;
          const firstNode = entry.$el[0];
          const expectedAfter = $lastEl[0];
          // Only move if not already in the right position
          if (expectedAfter && firstNode && expectedAfter.nextSibling !== firstNode) {
            $lastEl.after(entry.$el);
          }
          $lastEl = entry.$el.last() as any;
        }

        tracked = result as ForItem[];
      }),
    );

    disposeList.push(() => {
      for (const t of tracked) {
        for (const d of t.disposers) d();
        t.$el.remove();
      }
      $placeholder.remove();
    });
  },

  teleport($el, { expression }, scope, disposeList) {
    const el = $el[0];
    if (!el || !(el instanceof HTMLTemplateElement)) {
      console.warn(`[JQC] data-teleport must be on a <template> element`);
      return;
    }

    const targetSelector = expression;
    // Block teleporting to sensitive targets
    const _blockedTeleportTargets = /^(head|body|html|script|style)$/i;
    if (_blockedTeleportTargets.test(targetSelector.replace(/^[#.]/, ''))) {
      console.warn(`[JQC] data-teleport: blocked sensitive target "${targetSelector}"`);
      return;
    }
    const $target = $(targetSelector);
    if ($target.length === 0) {
      console.warn(`[JQC] data-teleport: target "${targetSelector}" not found`);
      return;
    }

    const fragment = el.content.cloneNode(true) as DocumentFragment;
    const $content = $(fragment.children as unknown as HTMLElement[]);
    $target.append($content);
    $el.remove();

    // Process directives on teleported content
    const childDisposers: Array<() => void> = [];
    $content.each(function () {
      processElRecursive($(this), scope, childDisposers);
    });

    disposeList.push(() => {
      for (const d of childDisposers) d();
      $content.remove();
    });
  },

  ignore() {
    // handled in the scanner, not as a reactive binding
  },

  cloak() {
    // removed after initialization in attach()/boot()
  },
};

// ─────────────────────────────────────────────
// Recursive directive processing helper
// ─────────────────────────────────────────────

function processElRecursive($el: JQuery, scope: Scope, disposeList: Array<() => void>): void {
  const bindings = parseDirectives($el);

  // If this element has data-for, ONLY process the for directive.
  // Other directives (data-text, data-class, etc.) will be processed
  // on the cloned copies inside the for directive with the correct child scope.
  const hasFor = $el[0]?.hasAttribute('data-for');
  if (hasFor) {
    for (const binding of bindings) {
      if (binding.name === 'for') {
        const processor = directives[binding.name];
        if (processor) processor($el, binding, scope, disposeList);
      }
    }
    return; // children handled by the for directive
  }

  for (const binding of bindings) {
    const processor = directives[binding.name];
    if (processor) {
      processor($el, binding, scope, disposeList);
    }
  }

  // Collect elements to skip (data-ignore + their children)
  const skipEls: HTMLElement[] = [];
  $el.find('[data-ignore]').each((_, el) => skipEls.push(el));

  // Also track data-for elements — their children must be skipped
  // because the for directive handles them with a child scope
  const forEls: HTMLElement[] = [];

  $el.find('*').each(function () {
    // Skip ignored subtrees
    if (skipEls.some(sk => sk === this || sk.contains(this))) return;
    // Skip children of data-for elements (already processed by for directive)
    if (forEls.some(fe => fe.contains(this))) return;

    const childEl = this as HTMLElement;

    // Element has data-for: process ONLY the for directive, track for child skipping
    if (childEl.hasAttribute('data-for')) {
      forEls.push(childEl);
      const childBindings = parseDirectives($(childEl));
      for (const binding of childBindings) {
        if (binding.name === 'for') {
          const processor = directives[binding.name];
          if (processor) processor($(childEl), binding, scope, disposeList);
        }
      }
      return;
    }

    const childBindings = parseDirectives($(childEl));
    for (const binding of childBindings) {
      const processor = directives[binding.name];
      if (processor) processor($(childEl), binding, scope, disposeList);
    }
  });
}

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

    // Skip transition attributes — they're read by the show processor directly
    if (afterPrefix === 'transition' || afterPrefix.startsWith('transition:')) continue;
    // Skip data-key — used by data-for, not a directive
    if (afterPrefix === 'key') continue;
    // Skip data-scope — handled separately
    if (afterPrefix === 'scope') continue;

    // e.g. "class:active", "on:click.prevent", "text", "show", "val.debounce.300"
    const colonIdx = afterPrefix.indexOf(':');
    let name: string;
    let arg: string | null;

    if (colonIdx >= 0) {
      // Has colon: data-on:click.prevent, data-class:active
      name = afterPrefix.slice(0, colonIdx);
      arg = afterPrefix.slice(colonIdx + 1);
    } else {
      // No colon: check for dot-modifiers (data-val.lazy, data-val.debounce.300)
      const dotIdx = afterPrefix.indexOf('.');
      if (dotIdx >= 0 && DIRECTIVE_NAMES.has(afterPrefix.slice(0, dotIdx))) {
        name = afterPrefix.slice(0, dotIdx);
        arg = afterPrefix.slice(dotIdx + 1);
      } else {
        name = afterPrefix;
        arg = null;
      }
    }

    if (!DIRECTIVE_NAMES.has(name)) continue;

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
  // Collect ignore roots once, then check via contains() — O(n×k) where k = ignore count
  const ignoreEls = $root.find('[data-ignore]').toArray();
  $root.find('*').each(function () {
    if (ignoreEls.some(ig => ig === this || ig.contains(this))) return;
    processEl($(this));
  });

  $root.removeAttr('data-cloak');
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

// ─────────────────────────────────────────────
// Data attribute parser (Stimulus-style)
// ─────────────────────────────────────────────

/** Names reserved by JQC — not passed as initial data */
const _reservedAttrs = new Set([
  'scope', 'jqc', 'cloak', 'ignore', 'ref', 'key', 'slot',
  'text', 'html', 'show', 'hide', 'if', 'for',
  'teleport', 'transition', 'jqc-attached', 'jqc-css',
]);

/**
 * Parse all non-directive data-* attributes from an element.
 * Auto-coerces types: numbers, booleans, JSON arrays/objects.
 *
 * ```html
 * <div data-scope="counter" data-count="42" data-name="John" data-active="true">
 * ```
 * → `{ count: 42, name: "John", active: true }`
 */
function parseDataAttrs(el: HTMLElement): Record<string, any> {
  const result: Record<string, any> = {};
  for (const attr of Array.from(el.attributes)) {
    if (!attr.name.startsWith('data-')) continue;
    const key = attr.name.slice(5); // strip "data-"

    // Skip JQC directives and reserved names
    if (_reservedAttrs.has(key)) continue;
    // Skip directive-style attrs (data-on:click, data-class:foo, etc.)
    if (key.includes(':')) continue;
    // Skip transition sub-attrs
    if (key.startsWith('transition')) continue;

    // Camelcase: data-page-size → pageSize
    const camel = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

    result[camel] = coerce(attr.value);
  }
  return result;
}

/** Auto-coerce string attribute to JS type */
function coerce(val: string): any {
  // Boolean
  if (val === 'true') return true;
  if (val === 'false') return false;
  // Null/undefined
  if (val === 'null') return null;
  if (val === 'undefined') return undefined;
  // Number (including negative and float)
  if (val !== '' && !isNaN(Number(val))) return Number(val);
  // JSON array or object
  if ((val.startsWith('[') && val.endsWith(']')) || (val.startsWith('{') && val.endsWith('}'))) {
    try { return JSON.parse(val); } catch { /* fall through */ }
  }
  // String
  return val;
}

// ─────────────────────────────────────────────
// Scope Registry (Alpine.data-style)
// ─────────────────────────────────────────────

type ScopeFactory = ($el: JQuery, $refs: Record<string, JQuery>, initial?: Record<string, any>, ctx?: ScopeContext) => Scope;
const _scopeRegistry = new Map<string, ScopeFactory>();
const _templateRegistry = new Map<string, string>(); // scope name → default HTML
const _slotRegistry = new Map<string, Map<string, string>>(); // scope name → { slotName → HTML }

/**
 * Register a named scope factory (Tier 2 components).
 * Like Alpine.data() — just a function that returns a reactive scope.
 *
 * ```ts
 * jqc.scope('dropdown', ($el, $refs, initial) => ({...}));
 * ```
 */
function registerScope(name: string, factory: ScopeFactory): void {
  _scopeRegistry.set(name, factory);
}

/**
 * Register a default template for a named scope.
 * When a data-scope element is empty, this template is auto-rendered.
 * Users override parts via `<template data-slot="name">` inside the element.
 *
 * ```ts
 * jqc.template('datatable', `
 *   <div data-slot="toolbar">...</div>
 *   <table>
 *     <thead data-slot="thead">...</thead>
 *     <tbody data-slot="tbody">...</tbody>
 *   </table>
 *   <div data-slot="footer">...</div>
 * `);
 * ```
 */
function registerTemplate(name: string, html: string): void {
  _templateRegistry.set(name, html);
}

/**
 * Process a data-scope element — supports both inline expressions (Tier 1)
 * and named scope factories (Tier 2).
 */
function processScope($el: JQuery, scopeExpr: string): AttachInstance {
  const el = $el[0];
  if (el.hasAttribute('data-jqc-attached')) {
    return { scope: {} as Scope, $refs: {}, destroy: () => {} };
  }

  // Collect refs within this scope (stop at nested data-scope boundaries)
  const $refs: Record<string, JQuery> = {};
  $el.find('[data-ref]').each((_, refEl) => {
    const closestScope = $(refEl).closest('[data-scope]')[0];
    if (closestScope === el) {
      $refs[refEl.getAttribute('data-ref')!] = $(refEl);
    }
  });

  // Parse initial data: JS-injected (jqc.init) > data-* attributes
  const jsData = _initData.get(el);
  const attrData = parseDataAttrs(el);
  const initialData = jsData ? { ...attrData, ...jsData } : attrData;
  if (jsData) _initData.delete(el); // consumed

  // ── Slots + Auto-render (BEFORE factory — effects need DOM to exist) ──

  // Collect user-defined slot overrides (direct children only)
  const userSlots = new Map<string, Element>();
  $el.children('template[data-slot]').each((_, tpl) => {
    const name = tpl.getAttribute('data-slot')!;
    userSlots.set(name, tpl);
  });

  // Auto-render: if element is empty (or only has slot templates), inject default template
  const defaultTpl = _templateRegistry.get(scopeExpr);
  const hasContent = $el.children().filter((_, child) =>
    !(child.tagName === 'TEMPLATE' && child.hasAttribute('data-slot'))
  ).length > 0;

  if (defaultTpl && !hasContent) {
    // Use <template> for parsing — avoids browser table restructuring
    const tplEl = document.createElement('template');
    tplEl.innerHTML = defaultTpl;
    const $tpl = $(tplEl.content);

    // Replace data-slot markers with user overrides
    userSlots.forEach((userTpl, slotName) => {
      const $marker = $tpl.find(`[data-slot="${slotName}"]`);
      if ($marker.length) {
        // Get content from the <template> element
        const tplEl = userTpl as HTMLTemplateElement;
        if (tplEl.content) {
          // Real <template> — clone its content
          $marker.replaceWith($(tplEl.content.cloneNode(true)).children());
        } else {
          // Fallback — use innerHTML
          $marker.replaceWith($(tplEl).html()!);
        }
      }
    });

    // Remove user slot templates from the element (consumed)
    $el.children('template[data-slot]').remove();

    // Inject the rendered template
    $el.append($tpl.contents());
  }

  // Re-collect refs after auto-render
  $el.find('[data-ref]').each((_, refEl) => {
    const closestScope = $(refEl).closest('[data-scope]')[0];
    if (closestScope === el) {
      $refs[refEl.getAttribute('data-ref')!] = $(refEl);
    }
  });

  // ── Factory ──

  let scope: Scope;
  let scopeCtx: ScopeContext | null = null;

  const factory = _scopeRegistry.get(scopeExpr);
  if (factory) {
    // Tier 2: Named scope — create ScopeContext and pass as 4th arg
    scopeCtx = new ScopeContext(el);
    scope = factory($el, $refs, initialData, scopeCtx);
  } else {
    // Tier 1: Inline scope — evaluate as object expression
    // SECURITY: validate via AST before compiling (same sandbox as directives)
    if (!_isSafeExpr(scopeExpr)) {
      console.error(`[JQC] data-scope: blocked unsafe expression "${scopeExpr}"`);
      scope = {} as Scope;
      return { scope, $refs, destroy: () => {} };
    }
    try {
      const fn = new Function(`return(${scopeExpr})`);
      const raw = fn();
      // Auto-wrap primitive values in signals
      scope = {} as Scope;
      for (const [key, val] of Object.entries(raw)) {
        if (val instanceof Signal || val instanceof Computed) {
          (scope as any)[key] = val;
        } else if (typeof val === 'function') {
          (scope as any)[key] = val;
        } else {
          // Auto-wrap in signal for reactivity
          (scope as any)[key] = signal(val);
        }
      }
    } catch (e) {
      console.error(`[JQC] data-scope: invalid expression "${scopeExpr}"`, e);
      scope = {} as Scope;
    }
  }

  // Merge initial data from data-* attributes into existing signals
  if (Object.keys(initialData).length > 0) {
    for (const [key, val] of Object.entries(initialData)) {
      const existing = (scope as any)[key];
      if (existing instanceof Signal && !(existing instanceof Computed)) {
        existing.value = val;
      }
    }
  }

  scope.$refs = $refs;

  // Add $dispatch to scope for both Tier 1 and Tier 2 (available in HTML expressions)
  scope.$dispatch = (name: string, detail?: any) => {
    el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  };

  // Process all directives within this scope
  const cleanups: (() => void)[] = [];
  const processEl = ($child: JQuery) => {
    const childEl = $child[0] as HTMLElement;
    const bindings = parseDirectives($child);

    // Element-level data-for: only process the for directive
    if (childEl?.hasAttribute('data-for')) {
      for (const binding of bindings) {
        if (binding.name === 'for') {
          const processor = directives[binding.name];
          if (processor) processor($child, binding, scope, cleanups);
        }
      }
      return;
    }

    for (const binding of bindings) {
      const processor = directives[binding.name];
      if (processor) {
        processor($child, binding, scope, cleanups);
      }
    }
  };

  processEl($el);

  const skipEls: HTMLElement[] = [];
  $el.find('[data-ignore], [data-scope]').each((_, skipEl) => {
    if (skipEl !== el) skipEls.push(skipEl);
  });
  const forEls: HTMLElement[] = [];

  $el.find('*').each(function () {
    if (skipEls.some(sk => sk === this || sk.contains(this))) return;
    if (forEls.some(fe => fe.contains(this))) return;

    const childEl = this as HTMLElement;
    if (childEl.hasAttribute('data-for') && !(childEl instanceof HTMLTemplateElement)) {
      forEls.push(childEl);
    }

    processEl($(childEl));
  });

  el.setAttribute('data-jqc-attached', 'true');
  el.removeAttribute('data-cloak');

  // Fire mounted lifecycle after directives are processed
  if (scopeCtx) scopeCtx._fireMounted();

  const instance: AttachInstance = {
    scope,
    $refs,
    destroy() {
      // Fire destroy lifecycle
      if (scopeCtx) scopeCtx._fireDestroy();
      for (const fn of cleanups) fn();
      el.removeAttribute('data-jqc-attached');
      _scopeInstances.delete(el);
    },
  };

  // Store for $parent lookup and auto-cleanup
  _scopeInstances.set(el, { instance, ctx: scopeCtx });

  return instance;
}

// ─────────────────────────────────────────────
// Enhanced Component Registry
// ─────────────────────────────────────────────

class Registry {
  private _components = new Map<string, (() => Scope) | { mount: Function }>();
  private _observer: MutationObserver | null = null;
  private _instances: AttachInstance[] = [];

  /** Register a scope factory (Tier 2) */
  scope(name: string, factory: ScopeFactory): void {
    _scopeRegistry.set(name, factory);
  }

  /** Register a full component definition (Tier 3) */
  component(name: string, def: { mount: Function }): void {
    this._components.set(name, def as any);
  }

  /** Register all components under a namespace */
  componentAll(namespace: string, components: Record<string, { mount: Function }>): void {
    for (const [name, def] of Object.entries(components)) {
      this._components.set(`${namespace}/${name}`, def as any);
    }
  }

  /** Register a setup function (backward compat with old register()) */
  register(name: string, setup: (() => Scope) | { mount: Function }): void {
    this._components.set(name, setup as any);
  }

  /** Get a registered component */
  get(name: string): (() => Scope) | { mount: Function } | undefined {
    return this._components.get(name) as any;
  }

  /** Auto-mount all [data-jqc] and [data-scope] elements within root */
  boot(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
    const instances: AttachInstance[] = [];

    // Mount data-scope elements (Tier 1 & 2)
    $(root).find('[data-scope]:not([data-jqc-attached])').each((_, el) => {
      const expr = el.getAttribute('data-scope');
      if (expr) instances.push(processScope($(el), expr));
    });

    // Mount data-jqc elements (Tier 3 / legacy)
    $(root).find('[data-jqc]:not([data-jqc-attached])').each((_, el) => {
      const instance = this._mountElement(el);
      if (instance) instances.push(instance);
    });

    this._instances.push(...instances);
    return instances;
  }

  /** Watch for dynamically added/removed elements */
  observe(root: HTMLElement | Document = document): void {
    if (this._observer) return;
    this._observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        // ── Handle added nodes ──
        for (const node of Array.from(mutation.addedNodes)) {
          if (node instanceof HTMLElement) {
            if (node.hasAttribute('data-scope') && !node.hasAttribute('data-jqc-attached')) {
              const expr = node.getAttribute('data-scope');
              if (expr) this._instances.push(processScope($(node), expr));
            }
            if (node.hasAttribute('data-jqc') && !node.hasAttribute('data-jqc-attached')) {
              const instance = this._mountElement(node);
              if (instance) this._instances.push(instance);
            }
            node.querySelectorAll?.('[data-scope]:not([data-jqc-attached]), [data-jqc]:not([data-jqc-attached])').forEach(child => {
              const el = child as HTMLElement;
              const scopeExpr = el.getAttribute('data-scope');
              const jqcName = el.getAttribute('data-jqc');
              if (scopeExpr) {
                this._instances.push(processScope($(el), scopeExpr));
              } else if (jqcName) {
                const instance = this._mountElement(el);
                if (instance) this._instances.push(instance);
              }
            });
          }
        }

        // ── Handle removed nodes — auto-cleanup ──
        for (const node of Array.from(mutation.removedNodes)) {
          if (node instanceof HTMLElement) {
            // Collect all attached scope elements in the removed subtree
            const attached: HTMLElement[] = [];
            if (node.hasAttribute('data-jqc-attached')) attached.push(node);
            node.querySelectorAll?.('[data-jqc-attached]').forEach(el => attached.push(el as HTMLElement));

            // Destroy deepest-first (reverse document order)
            attached.reverse();
            for (const el of attached) {
              const entry = _scopeInstances.get(el);
              if (entry) {
                entry.instance.destroy();
              }
              // Also remove from our tracked instances list
              this._instances = this._instances.filter(inst => inst !== entry?.instance);
            }
          }
        }
      }
    });
    this._observer.observe(root instanceof Document ? root.body : root, { childList: true, subtree: true });
  }

  /** Stop watching for new elements */
  disconnect(): void {
    this._observer?.disconnect();
    this._observer = null;
  }

  /** Destroy all mounted instances */
  destroyAll(): void {
    for (const instance of this._instances) instance.destroy();
    this._instances = [];
  }

  private _mountElement(el: HTMLElement): AttachInstance | null {
    const name = el.getAttribute('data-jqc');
    if (!name) return null;

    const entry = this._components.get(name);
    if (!entry) {
      console.warn(`[JQC] registry: no component "${name}"`);
      return null;
    }

    // Parse initial data from data-* attributes (Stimulus-style)
    const initialData = parseDataAttrs(el);

    if (typeof entry === 'function' && !('mount' in entry)) {
      return attach(el, entry as () => Scope);
    } else {
      const def = entry as { mount: ($root: JQuery, props?: any) => { destroy(): void } };
      const instance = def.mount($(el), initialData);
      return {
        scope: {} as Scope,
        $refs: {},
        destroy: () => instance.destroy(),
      };
    }
  }
}

export const registry = new Registry();

/** Public API for scope registration */
const _initData = new WeakMap<HTMLElement, Record<string, any>>();

export const jqc = {
  scope: registerScope,
  template: registerTemplate,

  /**
   * Pass initial data to a scope element via JS (no HTML attributes needed).
   * Call before boot(). Data is passed to the scope factory as the 3rd argument.
   *
   * ```ts
   * jqc.init('#my-table', { columns: [...], data: [...] });
   * boot();
   * ```
   */
  init(selectorOrEl: string | HTMLElement, data: Record<string, any>): void {
    const el = typeof selectorOrEl === 'string'
      ? document.querySelector(selectorOrEl) as HTMLElement
      : selectorOrEl;
    if (el) _initData.set(el, data);
  },

  bootScopes(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
    const instances: AttachInstance[] = [];
    $(root).find('[data-scope]:not([data-jqc-attached])').each((_, el) => {
      const expr = el.getAttribute('data-scope');
      if (expr) instances.push(processScope($(el), expr));
    });
    return instances;
  },
};

/** @deprecated Use registry.register() or registry.scope() */
export function register(name: string, setup: () => Scope): void {
  registry.register(name, setup);
}

/** @deprecated Use registry.boot() */
export function boot(root: JQuery | HTMLElement | Document = document): AttachInstance[] {
  return registry.boot(root);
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
