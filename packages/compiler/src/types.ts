/**
 * JQC Compiler — Type definitions
 */

// ── HTML Analysis Types ──

export interface DirectiveInfo {
  /** Full attribute name, e.g. "data-class:active" */
  attr: string;
  /** Directive name, e.g. "class", "text", "on" */
  name: string;
  /** Argument after ':', e.g. "active" in data-class:active, "click.prevent" in data-on:click.prevent */
  arg: string | null;
  /** Attribute value — the expression, e.g. "count > 0" */
  expression: string;
}

export interface ElementNode {
  /** CSS selector path for targeting this element in codegen */
  selector: string;
  /** Tag name */
  tag: string;
  /** Directives on this element */
  directives: DirectiveInfo[];
  /** Children (non-directive elements excluded) */
  children: ElementNode[];
  /** data-ref name if present */
  ref?: string;
  /** For data-for elements: parsed loop info */
  forInfo?: ForInfo;
  /** For data-key attribute */
  keyExpr?: string;
}

export interface ForInfo {
  itemVar: string;
  indexVar?: string;
  iterableExpr: string;
}

export interface DirectiveTree {
  /** Scope name */
  scopeName: string;
  /** Root element selector */
  rootSelector: string;
  /** All directive-bearing elements in this scope */
  elements: ElementNode[];
  /** All unique expressions referenced */
  expressions: Set<string>;
}

// ── JS Analysis Types ──

export interface SignalInfo {
  /** Variable name in the scope */
  name: string;
  /** Initial value expression (source text) */
  initialValue: string;
}

export interface ComputedInfo {
  /** Variable name */
  name: string;
  /** The compute function body expression (for simple computeds) */
  bodyExpr: string;
  /** Signal names read inside the compute function */
  dependencies: string[];
  /** True if the computed has a complex block body (multi-statement) */
  isComplex?: boolean;
  /** Full function body source for complex computeds */
  fullBody?: string;
}

export interface MethodInfo {
  /** Method name */
  name: string;
  /** Full source text of the method */
  source: string;
  /** Signal names this method writes to */
  writes: string[];
  /** Parameter names (for event handlers) */
  params: string[];
}

export interface StaticInfo {
  name: string;
  value: string;
}

export interface ScopeAnalysis {
  scopeName: string;
  signals: SignalInfo[];
  computeds: ComputedInfo[];
  methods: MethodInfo[];
  statics: StaticInfo[];
  /** All write sites: which signals are written and where */
  writeSites: WriteSite[];
}

export interface WriteSite {
  /** Signal name being written */
  signal: string;
  /** Context: 'method' or 'inline' */
  context: string;
  /** Method name if context is 'method' */
  methodName?: string;
}

// ── Dependency Graph Types ──

export interface DependencyGraph {
  scopeName: string;
  /** signal name → list of DOM updates that depend on it */
  signalToDom: Map<string, DomUpdate[]>;
  /** signal name → list of computed names that depend on it */
  signalToComputed: Map<string, string[]>;
  /** computed name → list of DOM updates that depend on it */
  computedToDom: Map<string, DomUpdate[]>;
}

export interface DomUpdate {
  /** Element selector */
  selector: string;
  /** Directive type */
  directive: string;
  /** Directive argument (class name, attr name, event name, etc.) */
  arg: string | null;
  /** Full expression */
  expression: string;
  /** All variables referenced in the expression */
  readsVars: string[];
}

// ── Codegen Types ──

export interface CompilerOutput {
  /** The generated pure jQuery code */
  code: string;
  /** Scope name */
  scopeName: string;
  /** Any warnings generated during compilation */
  warnings: string[];
}

export interface CompilerOptions {
  /** Wrap output in $(function() { ... }) — default true */
  wrapInReady?: boolean;
  /** Generate source comments — default false */
  comments?: boolean;
  /** Minify output — default false */
  minify?: boolean;
  /** Run optimizer on output — default true */
  optimize?: boolean;
}
