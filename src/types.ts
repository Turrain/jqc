/**
 * JQC Types — strict TypeScript types for the public API.
 */

import type { Signal, Computed } from './reactivity';

// ── Scope types ──

/** A reactive value: Signal, Computed, or plain value */
export type ReactiveValue<T> = Signal<T> | Computed<T> | T;

/** Scope property: signal, computed, method, or plain value */
export type ScopeProp =
  | Signal<any>
  | Computed<any>
  | ((...args: any[]) => any)
  | string | number | boolean | null | undefined
  | Record<string, any>
  | any[];

/** A typed scope — the return value of a scope factory */
export type TypedScope<T extends Record<string, ScopeProp>> = T & {
  $refs?: Record<string, JQuery>;
};

/** Scope factory with typed initial data and optional ScopeContext */
export type ScopeFactory<
  TScope extends Record<string, any> = Record<string, any>,
  TInitial extends Record<string, any> = Record<string, any>,
> = ($el: JQuery, $refs: Record<string, JQuery>, initial?: TInitial, ctx?: any) => TScope;

// ── Signal utility types ──

/** Extract the value type from a Signal */
export type SignalValue<T> = T extends Signal<infer V> ? V : T;

/** Extract value types from an array of Signals */
export type SignalValues<T extends Signal<any>[]> = {
  [K in keyof T]: T[K] extends Signal<infer V> ? V : never;
};

/** Make all properties Signals */
export type Signalify<T extends Record<string, any>> = {
  [K in keyof T]: Signal<T[K]>;
};

// ── Directive types ──

/** Valid directive names */
export type DirectiveName =
  | 'text' | 'html' | 'show' | 'hide'
  | 'if' | 'for'
  | 'val' | 'class' | 'attr' | 'prop' | 'css'
  | 'on' | 'ref'
  | 'transition' | 'teleport'
  | 'ignore' | 'cloak';

/** Event modifier names */
export type EventModifier =
  | 'prevent' | 'stop' | 'self' | 'once'
  | 'outside' | 'window' | 'document'
  | 'debounce' | 'throttle'
  | 'enter' | 'escape' | 'space' | 'tab'
  | 'arrow-up' | 'arrow-down' | 'arrow-left' | 'arrow-right'
  | 'shift' | 'ctrl' | 'alt' | 'meta'
  | 'backspace' | 'delete';

/** Val modifier names */
export type ValModifier = 'lazy' | 'debounce' | 'number' | 'trim';

// ── Column types (strict) ──

export type EditorType = 'text' | 'number' | 'select' | 'date';

export interface ColumnDef<TRow extends Record<string, any> = Record<string, any>> {
  /** Unique key — must match a property name in the row data */
  key: keyof TRow & string;
  /** Display label for the column header */
  label: string;
  /** Column width in pixels (undefined = auto) */
  width?: number;
  /** Whether the column is sortable (default: true) */
  sortable?: boolean;
  /** Whether the column is visible (default: true) */
  visible?: boolean;
  /** Whether cells in this column are editable */
  editable?: boolean;
  /** Editor type for inline editing */
  editorType?: EditorType;
  /** Options for select editor */
  options?: Array<string | { value: string; label: string }>;
  /** Whether the column can be used for grouping */
  groupable?: boolean;
  /** Custom render function */
  render?: (value: TRow[keyof TRow], row: TRow) => string;
  /** Custom value getter */
  getValue?: (row: TRow) => any;
}

// ── Row data type ──

export interface RowData {
  /** Unique identifier for the row */
  id: string | number;
  [key: string]: any;
}

// ── Hook types ──

/** Deps array for useEffect — signals or getter functions */
export type EffectDeps = Array<Signal<any> | (() => any)>;

/** Cleanup function returned from effects */
export type EffectCleanup = void | (() => void);

/** Reducer function type */
export type Reducer<S, A> = (state: S, action: A) => S;

/** useReducer return type */
export type UseReducerReturn<S, A> = [Signal<S>, (action: A) => void];

// ── Component types ──

/** Prop definition with strict typing */
export interface StrictPropDef<T = any> {
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  default?: T;
  required?: boolean;
  validate?: (value: T) => boolean;
}

/** Typed props definition */
export type PropsDef<T extends Record<string, any>> = {
  [K in keyof T]: StrictPropDef<T[K]>;
};

// ── Store types ──

export type SortDir = 'asc' | 'desc';
export type Density = 'compact' | 'cozy' | 'comfortable';

// ── Utility types ──

/** Deep partial — all nested properties optional */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** Make specific keys required */
export type RequireKeys<T, K extends keyof T> = T & Required<Pick<T, K>>;
