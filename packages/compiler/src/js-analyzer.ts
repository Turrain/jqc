/**
 * JQC Compiler — Pass 2: JS Analysis
 *
 * Parses JS/TS files, finds jqc.scope('name', factory) calls.
 * Extracts factory function AST, identifies:
 * - signal() calls → reactive variables
 * - computed() calls → derived values with dependency reads
 * - Write sites (.value =, .update(), ++, --)
 * - Returned methods and their signal writes
 * - Static values (strings, numbers)
 */

import * as acorn from 'acorn';
import type { ScopeAnalysis, SignalInfo, ComputedInfo, MethodInfo, StaticInfo, WriteSite } from './types';

type AnyNode = acorn.AnyNode & Record<string, any>;

/**
 * Analyze a JS/TS source string for jqc.scope() registrations.
 * Returns a map of scope name → analysis.
 */
export function analyzeJS(source: string): Map<string, ScopeAnalysis> {
  const result = new Map<string, ScopeAnalysis>();

  let ast: AnyNode;
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 2022,
      sourceType: 'module',
    }) as AnyNode;
  } catch {
    return result;
  }

  // Find all jqc.scope('name', factory) calls
  walkNode(ast, (node) => {
    if (!isJqcScopeCall(node)) return;

    const scopeName = node.arguments[0].value as string;
    const factoryNode = node.arguments[1];
    if (!factoryNode || (factoryNode.type !== 'ArrowFunctionExpression' && factoryNode.type !== 'FunctionExpression')) {
      return;
    }

    const analysis = analyzeFactory(scopeName, factoryNode, source);
    if (analysis) result.set(scopeName, analysis);
  });

  return result;
}

/**
 * Check if a node is a jqc.scope('name', factory) call.
 */
function isJqcScopeCall(node: AnyNode): boolean {
  if (node.type !== 'CallExpression') return false;
  const callee = node.callee;
  if (callee.type !== 'MemberExpression') return false;
  if (callee.object.type !== 'Identifier' || callee.object.name !== 'jqc') return false;
  if (callee.property.type !== 'Identifier' || callee.property.name !== 'scope') return false;
  if (node.arguments.length < 2) return false;
  if (node.arguments[0].type !== 'Literal' || typeof node.arguments[0].value !== 'string') return false;
  return true;
}

/**
 * Analyze a scope factory function to extract signals, computeds, methods, etc.
 */
function analyzeFactory(scopeName: string, factoryNode: AnyNode, source: string): ScopeAnalysis | null {
  const signals: SignalInfo[] = [];
  const computeds: ComputedInfo[] = [];
  const methods: MethodInfo[] = [];
  const statics: StaticInfo[] = [];
  const writeSites: WriteSite[] = [];

  // Set of signal variable names (for tracking writes)
  const signalNames = new Set<string>();
  const computedNames = new Set<string>();

  const body = factoryNode.body;

  // Track function declarations in the factory body (e.g. function prev() { ... })
  const localFunctions = new Map<string, AnyNode>();

  // If factory body is a block statement, scan its statements
  if (body.type === 'BlockStatement') {
    for (const stmt of body.body) {
      analyzeStatement(stmt, source, signals, computeds, signalNames, computedNames);
      // Also collect function declarations
      if (stmt.type === 'FunctionDeclaration' && stmt.id?.type === 'Identifier') {
        localFunctions.set(stmt.id.name, stmt);
      }
    }

    // Find the return statement to extract methods and statics
    const returnStmt = findReturn(body);
    if (returnStmt && returnStmt.argument) {
      analyzeReturnObject(returnStmt.argument, source, signals, computeds, methods, statics, signalNames, computedNames, writeSites, localFunctions);
    }
  }

  // Scan all methods for write sites
  for (const method of methods) {
    findWriteSitesInMethod(method, signalNames, writeSites);
  }

  return { scopeName, signals, computeds, methods, statics, writeSites };
}

/**
 * Analyze a statement in the factory body for signal/computed declarations.
 */
function analyzeStatement(
  stmt: AnyNode,
  source: string,
  signals: SignalInfo[],
  computeds: ComputedInfo[],
  signalNames: Set<string>,
  computedNames: Set<string>,
): void {
  if (stmt.type !== 'VariableDeclaration') return;

  for (const decl of stmt.declarations) {
    if (decl.type !== 'VariableDeclarator' || !decl.init) continue;
    if (decl.id.type !== 'Identifier') continue;

    const varName = decl.id.name;
    const init = decl.init;

    // Check for signal() call
    if (isCallTo(init, 'signal')) {
      const initialValue = init.arguments.length > 0
        ? source.slice(init.arguments[0].start, init.arguments[0].end)
        : 'undefined';
      signals.push({ name: varName, initialValue });
      signalNames.add(varName);
      continue;
    }

    // Check for computed() call
    if (isCallTo(init, 'computed')) {
      const computeFn = init.arguments[0];
      if (computeFn && (computeFn.type === 'ArrowFunctionExpression' || computeFn.type === 'FunctionExpression')) {
        const extracted = extractComputedBody(computeFn, source);
        const deps = findSignalReads(computeFn, signalNames);
        computeds.push({ name: varName, bodyExpr: extracted.bodyExpr, dependencies: deps, isComplex: extracted.isComplex, fullBody: extracted.fullBody });
        computedNames.add(varName);
      }
      continue;
    }
  }
}

/**
 * Analyze the return statement's object expression.
 * Each property is either a signal reference, computed reference, method, or static.
 */
function analyzeReturnObject(
  obj: AnyNode,
  source: string,
  signals: SignalInfo[],
  computeds: ComputedInfo[],
  methods: MethodInfo[],
  statics: StaticInfo[],
  signalNames: Set<string>,
  computedNames: Set<string>,
  writeSites: WriteSite[],
  localFunctions?: Map<string, AnyNode>,
): void {
  if (obj.type !== 'ObjectExpression') return;

  for (const prop of obj.properties) {
    if (prop.type === 'SpreadElement') continue;
    if (prop.type !== 'Property') continue;

    const key = prop.key;
    let name: string;
    if (key.type === 'Identifier') {
      name = key.name;
    } else if (key.type === 'Literal') {
      name = String(key.value);
    } else {
      continue;
    }

    const value = prop.value;

    // Shorthand: { count } — referencing a signal/computed/function by name
    if (prop.shorthand) {
      if (signalNames.has(name) || computedNames.has(name)) {
        continue; // Already tracked
      }
      // Check if it references a local function declaration
      if (localFunctions?.has(name)) {
        const fnNode = localFunctions.get(name)!;
        const methodSource = source.slice(fnNode.start, fnNode.end);
        const params = fnNode.params?.map((p: AnyNode) => source.slice(p.start, p.end)) || [];
        const writes = findSignalWritesInNode(fnNode, signalNames, source);
        methods.push({ name, source: methodSource, writes, params });
        continue;
      }
      continue;
    }

    // Signal/computed reference: { count: count }
    if (value.type === 'Identifier') {
      if (signalNames.has(value.name) || computedNames.has(value.name)) {
        continue; // Already tracked
      }
      // Check if it references a local function declaration
      if (localFunctions?.has(value.name)) {
        const fnNode = localFunctions.get(value.name)!;
        const methodSource = source.slice(fnNode.start, fnNode.end);
        const params = fnNode.params?.map((p: AnyNode) => source.slice(p.start, p.end)) || [];
        const writes = findSignalWritesInNode(fnNode, signalNames, source);
        methods.push({ name, source: methodSource, writes, params });
        continue;
      }
      // Static reference to another variable
      statics.push({ name, value: source.slice(value.start, value.end) });
      continue;
    }

    // Method: { inc: () => ... } or { inc: function() ... } or { inc() { ... } }
    if (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') {
      const methodSource = source.slice(value.start, value.end);
      const params = value.params.map((p: AnyNode) => source.slice(p.start, p.end));
      const writes = findSignalWritesInNode(value, signalNames, source);
      methods.push({ name, source: methodSource, writes, params });
      continue;
    }

    // Static value: { label: "hello" }
    if (value.type === 'Literal') {
      statics.push({ name, value: JSON.stringify(value.value) });
      continue;
    }

    // Inline computed: { doubled: computed(() => ...) }
    if (isCallTo(value, 'computed')) {
      const computeFn = value.arguments[0];
      if (computeFn && (computeFn.type === 'ArrowFunctionExpression' || computeFn.type === 'FunctionExpression')) {
        const extracted = extractComputedBody(computeFn, source);
        const deps = findSignalReads(computeFn, signalNames);
        computeds.push({ name, bodyExpr: extracted.bodyExpr, dependencies: deps, isComplex: extracted.isComplex, fullBody: extracted.fullBody });
        computedNames.add(name);
      }
      continue;
    }

    // Inline signal: { count: signal(0) }
    if (isCallTo(value, 'signal')) {
      const initialValue = value.arguments.length > 0
        ? source.slice(value.arguments[0].start, value.arguments[0].end)
        : 'undefined';
      signals.push({ name, initialValue });
      signalNames.add(name);
      continue;
    }

    // Other expression — treat as static
    statics.push({ name, value: source.slice(value.start, value.end) });
  }
}

/**
 * Find signal .value reads inside a computed function.
 */
function findSignalReads(node: AnyNode, signalNames: Set<string>): string[] {
  const reads = new Set<string>();
  walkNode(node, (n) => {
    // signal.value
    if (n.type === 'MemberExpression' && !n.computed &&
        n.property.type === 'Identifier' && n.property.name === 'value' &&
        n.object.type === 'Identifier' && signalNames.has(n.object.name)) {
      reads.add(n.object.name);
    }
    // signal.peek() — also a read for dependency purposes
    if (n.type === 'CallExpression' &&
        n.callee.type === 'MemberExpression' && !n.callee.computed &&
        n.callee.property.type === 'Identifier' && n.callee.property.name === 'peek' &&
        n.callee.object.type === 'Identifier' && signalNames.has(n.callee.object.name)) {
      reads.add(n.callee.object.name);
    }
  });
  return Array.from(reads);
}

/**
 * Find signal writes in a node (method body, event handler, etc.).
 * Patterns: signal.value = x, signal.update(fn), signal.value++, --signal.value
 */
function findSignalWritesInNode(node: AnyNode, signalNames: Set<string>, _source: string): string[] {
  const writes = new Set<string>();
  walkNode(node, (n) => {
    // signal.value = x
    if (n.type === 'AssignmentExpression' &&
        n.left.type === 'MemberExpression' && !n.left.computed &&
        n.left.property.type === 'Identifier' && n.left.property.name === 'value' &&
        n.left.object.type === 'Identifier' && signalNames.has(n.left.object.name)) {
      writes.add(n.left.object.name);
    }
    // signal.update(fn)
    if (n.type === 'CallExpression' &&
        n.callee.type === 'MemberExpression' && !n.callee.computed &&
        n.callee.property.type === 'Identifier' && n.callee.property.name === 'update' &&
        n.callee.object.type === 'Identifier' && signalNames.has(n.callee.object.name)) {
      writes.add(n.callee.object.name);
    }
    // signal.value++ / ++signal.value / signal.value-- / --signal.value
    if (n.type === 'UpdateExpression' &&
        n.argument.type === 'MemberExpression' && !n.argument.computed &&
        n.argument.property.type === 'Identifier' && n.argument.property.name === 'value' &&
        n.argument.object.type === 'Identifier' && signalNames.has(n.argument.object.name)) {
      writes.add(n.argument.object.name);
    }
  });
  return Array.from(writes);
}

/**
 * Find write sites within a method and record them.
 */
function findWriteSitesInMethod(method: MethodInfo, signalNames: Set<string>, writeSites: WriteSite[]): void {
  for (const sig of method.writes) {
    writeSites.push({
      signal: sig,
      context: 'method',
      methodName: method.name,
    });
  }
}

/**
 * Extract the body expression of a computed function.
 * For `() => count.value * 2`, returns "count * 2" (with .value stripped).
 * For `() => { return count.value * 2; }`, extracts the return expression.
 * For complex block bodies (multiple statements), returns the full body.
 */
function extractComputedBody(fn: AnyNode, source: string): { bodyExpr: string; isComplex: boolean; fullBody?: string } {
  if (fn.body.type === 'BlockStatement') {
    // Count statements (excluding return)
    const stmts = fn.body.body;
    const nonReturnStmts = stmts.filter((s: AnyNode) => s.type !== 'ReturnStatement');

    if (nonReturnStmts.length > 0) {
      // Complex block body — multiple statements before the return
      // Extract the full body, stripping signal accessors
      const fullBody = stripSignalAccessors(source.slice(fn.body.start + 1, fn.body.end - 1).trim());
      const ret = findReturn(fn.body);
      const bodyExpr = ret?.argument
        ? stripSignalAccessors(source.slice(ret.argument.start, ret.argument.end))
        : 'undefined';
      return { bodyExpr, isComplex: true, fullBody };
    }

    // Simple block body: just return expr
    const ret = findReturn(fn.body);
    const bodyExpr = ret?.argument
      ? stripSignalAccessors(source.slice(ret.argument.start, ret.argument.end))
      : 'undefined';
    return { bodyExpr, isComplex: false };
  }

  // Arrow with expression body
  const bodyExpr = stripSignalAccessors(source.slice(fn.body.start, fn.body.end));
  return { bodyExpr, isComplex: false };
}

/**
 * Strip .value and .peek() from expressions for the compiled output.
 * In compiled mode, signals are plain variables.
 */
export function stripSignalAccessors(expr: string): string {
  return expr
    .replace(/\.peek\(\)/g, '')
    .replace(/\.value/g, '');
}

// ── Helpers ──

function isCallTo(node: AnyNode, fnName: string): boolean {
  if (node.type !== 'CallExpression') return false;
  if (node.callee.type === 'Identifier' && node.callee.name === fnName) return true;
  return false;
}

function findReturn(body: AnyNode): AnyNode | null {
  if (body.type !== 'BlockStatement') return null;
  for (const stmt of body.body) {
    if (stmt.type === 'ReturnStatement') return stmt;
  }
  return null;
}

function walkNode(node: AnyNode, visitor: (n: AnyNode) => void): void {
  if (!node || typeof node !== 'object') return;
  visitor(node);

  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
    const val = (node as any)[key];
    if (Array.isArray(val)) {
      for (const child of val) {
        if (child && typeof child === 'object' && child.type) {
          walkNode(child, visitor);
        }
      }
    } else if (val && typeof val === 'object' && val.type) {
      walkNode(val, visitor);
    }
  }
}
