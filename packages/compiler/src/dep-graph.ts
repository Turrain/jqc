/**
 * JQC Compiler — Pass 3: Dependency Graph
 *
 * Matches HTML directives to JS signals by scope name.
 * Builds signal → [directives] dependency map.
 */

import type {
  DirectiveTree, ScopeAnalysis, DependencyGraph, DomUpdate, ElementNode,
} from './types';

/**
 * Build a dependency graph for a scope.
 * Maps each signal to the DOM updates that depend on it.
 */
export function buildDependencyGraph(
  directives: DirectiveTree,
  analysis: ScopeAnalysis,
): DependencyGraph {
  const signalNames = new Set(analysis.signals.map(s => s.name));
  const computedNames = new Set(analysis.computeds.map(c => c.name));
  const allReactiveNames = new Set([...signalNames, ...computedNames]);

  const signalToDom = new Map<string, DomUpdate[]>();
  const signalToComputed = new Map<string, string[]>();
  const computedToDom = new Map<string, DomUpdate[]>();

  // Initialize maps
  for (const s of analysis.signals) {
    signalToDom.set(s.name, []);
  }
  for (const c of analysis.computeds) {
    computedToDom.set(c.name, []);
  }

  // Build computed dependency map: signal → [computed names]
  for (const comp of analysis.computeds) {
    for (const dep of comp.dependencies) {
      if (!signalToComputed.has(dep)) {
        signalToComputed.set(dep, []);
      }
      signalToComputed.get(dep)!.push(comp.name);
    }
  }

  // Process each directive-bearing element
  for (const element of directives.elements) {
    for (const directive of element.directives) {
      // Skip non-binding directives
      if (directive.name === 'ref' || directive.name === 'ignore' || directive.name === 'cloak') continue;

      const readsVars = extractVariableReads(directive.expression, allReactiveNames, analysis);

      if (readsVars.length === 0 && directive.name !== 'on') continue;

      const domUpdate: DomUpdate = {
        selector: element.selector,
        directive: directive.name,
        arg: directive.arg,
        expression: directive.expression,
        readsVars,
      };

      // For event directives, we don't add to dependency graph (they're event handlers)
      if (directive.name === 'on') continue;

      // Add to each signal/computed's dependency list
      for (const varName of readsVars) {
        if (signalNames.has(varName)) {
          signalToDom.get(varName)!.push(domUpdate);
        } else if (computedNames.has(varName)) {
          computedToDom.get(varName)!.push(domUpdate);
        }
      }
    }
  }

  return {
    scopeName: directives.scopeName,
    signalToDom,
    signalToComputed,
    computedToDom,
  };
}

/**
 * Extract variable names referenced in a directive expression.
 *
 * For simple identifiers like "count", returns ["count"].
 * For complex expressions like "count > 0", extracts all identifiers
 * that match known reactive names.
 *
 * Conservative: includes a variable if there's any chance it's read.
 */
function extractVariableReads(
  expression: string,
  reactiveNames: Set<string>,
  analysis: ScopeAnalysis,
): string[] {
  const reads = new Set<string>();

  // Simple identifier
  if (/^[a-zA-Z_$][\w$]*$/.test(expression)) {
    if (reactiveNames.has(expression)) {
      reads.add(expression);
    }
    return Array.from(reads);
  }

  // For-loop iterable expression
  const forMatch = expression.match(/^\(?(\w+)(?:\s*,\s*(\w+))?\)?\s+in\s+(.+)$/);
  if (forMatch) {
    const iterableExpr = forMatch[3];
    return extractVariableReads(iterableExpr, reactiveNames, analysis);
  }

  // Complex expression — scan for all identifier tokens
  // Use word boundary matching to find reactive variable references
  for (const name of reactiveNames) {
    // Match the name as a whole word (not part of another identifier)
    const re = new RegExp(`\\b${escapeRegExp(name)}\\b`);
    if (re.test(expression)) {
      reads.add(name);
    }
  }

  // Also check for method calls that might reference reactive state
  // e.g., "removeTodo(todo.id)" — the expression itself may not contain signal names
  // but the method it calls might write signals
  for (const method of analysis.methods) {
    const re = new RegExp(`\\b${escapeRegExp(method.name)}\\b`);
    if (re.test(expression)) {
      // This is a method call in an event handler expression — skip for DOM deps
      // (handled by event codegen separately)
    }
  }

  return Array.from(reads);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
