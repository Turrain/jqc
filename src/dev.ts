/**
 * JQC Dev Helpers — runtime warnings and type guards for development.
 *
 * These checks are designed to catch common mistakes early.
 * Import 'jqc/dev' in development to enable all warnings.
 */

import { Signal, Computed } from './reactivity';

const _warned = new Set<string>();

function warnOnce(id: string, msg: string): void {
  if (_warned.has(id)) return;
  _warned.add(id);
  console.warn(`[JQC] ${msg}`);
}

// ── Signal misuse checks ──

/**
 * Check if a value is a Signal (not just a plain value).
 * Useful when you expect a Signal but might get a raw value.
 */
export function isSignal<T>(value: any): value is Signal<T> {
  return value instanceof Signal;
}

/**
 * Check if a value is a Computed signal.
 */
export function isComputed<T>(value: any): value is Computed<T> {
  return value instanceof Computed;
}

/**
 * Assert that a value is a Signal. Throws in development.
 */
export function assertSignal(value: any, name?: string): asserts value is Signal<any> {
  if (!(value instanceof Signal)) {
    throw new TypeError(
      `[JQC] Expected Signal${name ? ` for "${name}"` : ''}, got ${typeof value}: ${String(value)}`
    );
  }
}

/**
 * Assert that a value is NOT a Signal (common mistake: passing signal instead of signal.value).
 */
export function assertNotSignal(value: any, context?: string): void {
  if (value instanceof Signal) {
    warnOnce(
      `not-signal-${context}`,
      `Got a Signal where a plain value was expected${context ? ` (${context})` : ''}. Did you forget .value?`
    );
  }
}

// ── Scope factory checks ──

/**
 * Validate a scope factory's return value. Warns about common issues.
 */
export function validateScope(scope: Record<string, any>, name?: string): void {
  const prefix = name ? `[${name}] ` : '';

  for (const [key, val] of Object.entries(scope)) {
    // Warn if a function returns a Signal (should probably be a computed)
    if (typeof val === 'function' && key !== '$refs') {
      // Can't check return type at creation, but name heuristic helps
      if (key.startsWith('get') || key.startsWith('is') || key.startsWith('has')) {
        warnOnce(
          `scope-getter-${name}-${key}`,
          `${prefix}"${key}" looks like a getter — consider using computed() instead of a function for reactive updates`
        );
      }
    }

    // Warn if a plain object/array is used instead of signal
    if (val !== null && typeof val === 'object' && !(val instanceof Signal) && key !== '$refs') {
      if (Array.isArray(val) || Object.getPrototypeOf(val) === Object.prototype) {
        warnOnce(
          `scope-plain-${name}-${key}`,
          `${prefix}"${key}" is a plain ${Array.isArray(val) ? 'array' : 'object'}. Wrap in signal() for reactivity.`
        );
      }
    }
  }
}

// ── Column definition checks ──

export interface StrictColumnDef {
  key: string;
  label: string;
  width?: number;
  sortable?: boolean;
  visible?: boolean;
  editable?: boolean;
  editorType?: 'text' | 'number' | 'select' | 'date';
  options?: Array<string | { value: string; label: string }>;
}

export function validateColumns(columns: any[], context?: string): columns is StrictColumnDef[] {
  if (!Array.isArray(columns)) {
    console.error(`[JQC] ${context || 'columns'}: expected array, got ${typeof columns}`);
    return false;
  }

  let valid = true;
  columns.forEach((col, i) => {
    if (!col.key) {
      console.error(`[JQC] ${context || 'columns'}[${i}]: missing required "key" property`);
      valid = false;
    }
    if (!col.label) {
      warnOnce(`col-label-${i}`, `${context || 'columns'}[${i}]: missing "label" — will show empty header`);
    }
    if (col.editable && col.editorType === 'select' && (!col.options || !col.options.length)) {
      console.error(`[JQC] ${context || 'columns'}[${i}] "${col.key}": editorType is "select" but no options provided`);
      valid = false;
    }
    if (col.width !== undefined && (typeof col.width !== 'number' || col.width < 0)) {
      console.error(`[JQC] ${context || 'columns'}[${i}] "${col.key}": width must be a positive number, got ${col.width}`);
      valid = false;
    }
  });

  return valid;
}

// ── PropDef validation ──

export function validatePropValue(value: any, def: { type?: string; required?: boolean; validate?: (v: any) => boolean }, name: string): boolean {
  if (def.required && (value === undefined || value === null)) {
    console.error(`[JQC] Prop "${name}" is required but got ${value}`);
    return false;
  }

  if (value !== undefined && value !== null && def.type) {
    const actualType = Array.isArray(value) ? 'array' : typeof value;
    if (actualType !== def.type) {
      warnOnce(
        `prop-type-${name}`,
        `Prop "${name}" expected type "${def.type}", got "${actualType}"`
      );
    }
  }

  if (def.validate && value !== undefined && !def.validate(value)) {
    console.error(`[JQC] Prop "${name}" failed custom validation`);
    return false;
  }

  return true;
}

// ── Effect debugging ──

let _effectDepth = 0;
const _MAX_EFFECT_DEPTH = 100;

/**
 * Track effect nesting depth. Warns if effects are nested too deeply
 * (usually indicates an infinite loop or circular dependency).
 */
export function trackEffectDepth(entering: boolean): void {
  if (entering) {
    _effectDepth++;
    if (_effectDepth > _MAX_EFFECT_DEPTH) {
      throw new Error(
        `[JQC] Effect recursion depth exceeded ${_MAX_EFFECT_DEPTH}. ` +
        `This usually means an effect is writing to a signal it reads, causing an infinite loop.`
      );
    }
  } else {
    _effectDepth--;
  }
}

// ── Helpful error messages ──

export const errors = {
  signalInTemplate: (expr: string) =>
    `[JQC] Expression "${expr}" returned a Signal object. ` +
    `Did you forget .value? Use "signal.value" or just "signalName" (auto-unwrapped in templates).`,

  circularComputed: (name?: string) =>
    `[JQC] Circular dependency detected in computed${name ? ` "${name}"` : ''}. ` +
    `A computed is reading itself, causing infinite recursion.`,

  readonlySignal: (name?: string) =>
    `[JQC] Attempted to write to a Computed signal${name ? ` "${name}"` : ''}. ` +
    `Computed signals are read-only. Use a writable signal() instead.`,

  scopeNotFound: (name: string) =>
    `[JQC] Scope "${name}" not registered. ` +
    `Did you forget to call jqc.scope("${name}", factory)?`,

  templateNotFound: (name: string) =>
    `[JQC] Template "${name}" not registered and element is empty. ` +
    `Either add HTML content or call jqc.template("${name}", html\`...\`).`,

  invalidDirective: (attr: string) =>
    `[JQC] Unknown directive "${attr}". ` +
    `Valid directives: data-text, data-html, data-show, data-hide, data-if, data-for, ` +
    `data-val, data-class:*, data-attr:*, data-prop:*, data-css:*, data-on:*, data-ref, data-teleport.`,
} as const;
