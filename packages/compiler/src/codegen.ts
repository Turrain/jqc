/**
 * JQC Compiler — Pass 4: Code Generation
 *
 * Generates pure jQuery code from dependency graph.
 * Zero JQC runtime — no signal, no effect, no proxy.
 */

import type {
  ScopeAnalysis, DependencyGraph, DirectiveTree, DomUpdate,
  CompilerOutput, CompilerOptions, ElementNode, ComputedInfo,
} from './types';
import { stripSignalAccessors } from './js-analyzer';

/**
 * Generate pure jQuery output for a single scope.
 */
export function generateCode(
  directives: DirectiveTree,
  analysis: ScopeAnalysis,
  depGraph: DependencyGraph,
  options: CompilerOptions = {},
): CompilerOutput {
  const { wrapInReady = true, comments = false } = options;
  const warnings: string[] = [];
  const lines: string[] = [];
  const indent = '  ';

  // ── Start wrapper ──
  if (wrapInReady) {
    lines.push('$(function() {');
  }

  const base = wrapInReady ? indent : '';
  const inner = base + indent;
  const innerInner = inner + indent;

  // Pre-compute which computeds feed data-for directives
  const forComputedNames = new Set<string>();
  for (const el of directives.elements) {
    if (el.forInfo) {
      const iterName = el.forInfo.iterableExpr.match(/^[a-zA-Z_$][\w$]*/)?.[0];
      if (iterName && analysis.computeds.some(c => c.name === iterName)) {
        forComputedNames.add(iterName);
      }
    }
  }
  setForComputedNames(forComputedNames);

  lines.push(`${base}$('${directives.rootSelector}').each(function() {`);
  lines.push(`${inner}var $el = $(this);`);

  // ── Element variable declarations ──
  if (comments) lines.push('');
  if (comments) lines.push(`${inner}// Element references`);

  const elementVars = generateElementVars(directives, analysis, depGraph, inner);
  for (const line of elementVars.lines) {
    lines.push(line);
  }

  // ── State declarations (plain variables) ──
  if (analysis.signals.length > 0) {
    if (comments) lines.push('');
    if (comments) lines.push(`${inner}// State`);
    for (const sig of analysis.signals) {
      const initExpr = compileInitialValue(sig.name, sig.initialValue, inner);
      lines.push(`${inner}var ${sig.name} = ${initExpr};`);
    }
  }

  // ── Static values ──
  for (const stat of analysis.statics) {
    lines.push(`${inner}var ${stat.name} = ${stat.value};`);
  }

  // ── Compiled methods (functions that modify state) ──
  if (comments && analysis.methods.length > 0) lines.push('');
  if (comments && analysis.methods.length > 0) lines.push(`${inner}// Methods`);
  for (const method of analysis.methods) {
    const compiledBody = compileMethodBody(method, analysis, innerInner);
    // Collect syncs needed, grouping by identical sync body to avoid duplicate calls
    // after optimizer merges them into one function
    const syncsNeeded: string[] = [];
    const syncBodies = new Map<string, string>(); // body signature → first sync name
    for (const writtenSignal of method.writes) {
      if (!hasSyncFunction(writtenSignal, depGraph)) continue;
      // Build a signature for this sync's body (what it actually does)
      const deps = depGraph.signalToComputed.get(writtenSignal) || [];
      const domUpdates = depGraph.signalToDom.get(writtenSignal) || [];
      const sig = JSON.stringify({ deps, dom: domUpdates.map(d => d.selector + d.directive) });
      if (!syncBodies.has(sig)) {
        syncBodies.set(sig, writtenSignal);
        syncsNeeded.push(writtenSignal);
      }
    }
    lines.push(`${inner}function ${method.name}(${method.params.join(', ')}) {`);
    lines.push(...compiledBody);
    for (const sig of syncsNeeded) {
      lines.push(`${innerInner}$sync_${sig}();`);
    }
    lines.push(`${inner}}`);
  }

  // ── Complex computed helper functions ──
  for (const comp of analysis.computeds) {
    if (comp.isComplex && comp.fullBody) {
      if (comments) lines.push('');
      lines.push(`${inner}function _compute_${comp.name}() {`);
      for (const bodyLine of comp.fullBody.split('\n')) {
        lines.push(`${innerInner}${bodyLine.trim()}`);
      }
      lines.push(`${inner}}`);
    }
  }

  // ── $sync functions ──
  if (comments) lines.push('');
  if (comments) lines.push(`${inner}// Sync functions — update DOM when state changes`);

  const syncFunctions = generateSyncFunctions(analysis, depGraph, directives, inner, innerInner, elementVars.varMap);
  for (const line of syncFunctions) {
    lines.push(line);
  }

  // ── data-for sync functions ──
  const forBindings = generateForBindings(directives, analysis, depGraph, inner, innerInner, elementVars.varMap);
  if (forBindings.length > 0) {
    if (comments) lines.push('');
    for (const line of forBindings) {
      lines.push(line);
    }
  }

  // ── Initial render ──
  // Find the sync with the broadest coverage (updates the most DOM) and call that.
  // If there are syncs that cover different DOM subsets, call each once.
  if (comments) lines.push('');
  if (comments) lines.push(`${inner}// Initial render`);

  // Deduplicate initial sync calls — same approach as methods:
  // group by sync body signature, emit only one per unique body.
  const initSyncBodies = new Map<string, string>();
  for (const sig of analysis.signals) {
    if (!hasSyncFunction(sig.name, depGraph)) continue;
    const deps = depGraph.signalToComputed.get(sig.name) || [];
    const domUpdates = depGraph.signalToDom.get(sig.name) || [];
    const bodySig = JSON.stringify({ deps, dom: domUpdates.map(d => d.selector + d.directive) });
    if (!initSyncBodies.has(bodySig)) {
      initSyncBodies.set(bodySig, sig.name);
      lines.push(`${inner}$sync_${sig.name}();`);
    }
  }

  // ── Event bindings ──
  const eventBindings = generateEventBindings(directives, analysis, depGraph, inner, innerInner, elementVars.varMap);
  if (eventBindings.length > 0) {
    if (comments) lines.push('');
    if (comments) lines.push(`${inner}// Events`);
    for (const line of eventBindings) {
      lines.push(line);
    }
  }

  // ── data-val two-way bindings ──
  const valBindings = generateValBindings(directives, analysis, depGraph, inner, innerInner, elementVars.varMap);
  if (valBindings.length > 0) {
    if (comments) lines.push('');
    for (const line of valBindings) {
      lines.push(line);
    }
  }

  lines.push(`${base}});`);
  if (wrapInReady) {
    lines.push('});');
  }

  return {
    code: lines.join('\n'),
    scopeName: analysis.scopeName,
    warnings,
  };
}

// ── Element Variable Generation ──

interface ElementVarResult {
  lines: string[];
  varMap: Map<string, string>; // selector → variable name
}

function generateElementVars(
  directives: DirectiveTree,
  _analysis: ScopeAnalysis,
  _depGraph: DependencyGraph,
  indent: string,
): ElementVarResult {
  const lines: string[] = [];
  const varMap = new Map<string, string>();
  const usedNames = new Set<string>();
  let varCounter = 0;

  // Collect all selectors that need jQuery variables
  for (const element of directives.elements) {
    if (!element.selector) continue; // root element — already have $el
    if (varMap.has(element.selector)) continue;

    // Build a descriptive variable name, ensuring uniqueness
    let varName = buildVarName(element, varCounter);
    while (usedNames.has(varName)) {
      varCounter++;
      varName = buildVarName(element, varCounter);
    }
    usedNames.add(varName);
    varCounter++;
    varMap.set(element.selector, varName);
    lines.push(`${indent}var ${varName} = $el.find('${escapeSelector(element.selector)}');`);
  }

  return { lines, varMap };
}

function buildVarName(element: ElementNode, counter: number): string {
  if (element.ref) {
    return `$ref_${element.ref}`;
  }

  // Try to build from the most identifying directive
  const firstDirective = element.directives[0];
  if (firstDirective) {
    if (firstDirective.name === 'for') {
      const forInfo = element.forInfo;
      if (forInfo) return `$for_${sanitizeVarName(forInfo.iterableExpr)}`;
    }
    if (firstDirective.name === 'text') {
      return `$text_${sanitizeVarName(firstDirective.expression)}`;
    }
    if (firstDirective.name === 'on') {
      const event = firstDirective.arg?.split('.')[0] || 'event';
      const handler = sanitizeVarName(firstDirective.expression);
      return `$${event}_${handler}`;
    }
    if (firstDirective.name === 'val') {
      return `$val_${sanitizeVarName(firstDirective.expression)}`;
    }
    if (firstDirective.name === 'show' || firstDirective.name === 'hide') {
      return `$${firstDirective.name}_${sanitizeVarName(firstDirective.expression)}`;
    }
    if (firstDirective.arg) {
      return `$${firstDirective.name}_${firstDirective.arg.split('.')[0]}_${counter}`;
    }
    return `$${firstDirective.name}_${sanitizeVarName(firstDirective.expression)}_${counter}`;
  }
  return `$el_${counter}`;
}

function sanitizeVarName(expr: string): string {
  const match = expr.match(/^[a-zA-Z_$][\w$]*/);
  return match ? match[0] : `expr${expr.length}`;
}

// ── Sync Function Generation ──

function generateSyncFunctions(
  analysis: ScopeAnalysis,
  depGraph: DependencyGraph,
  _directives: DirectiveTree,
  indent: string,
  innerIndent: string,
  varMap: Map<string, string>,
): string[] {
  const lines: string[] = [];

  for (const sig of analysis.signals) {
    if (!hasSyncFunction(sig.name, depGraph)) continue;

    lines.push(`${indent}function $sync_${sig.name}() {`);

    // First, recalculate any computeds that depend on this signal
    const dependentComputeds = depGraph.signalToComputed.get(sig.name) || [];
    for (const compName of dependentComputeds) {
      const comp = analysis.computeds.find(c => c.name === compName);
      if (comp) {
        if (comp.isComplex) {
          lines.push(`${innerIndent}var ${comp.name} = _compute_${comp.name}();`);
        } else {
          lines.push(`${innerIndent}var ${comp.name} = ${comp.bodyExpr};`);
        }
      }
    }

    // Then update all DOM that depends on this signal
    const domUpdates = depGraph.signalToDom.get(sig.name) || [];
    for (const update of domUpdates) {
      const updateLines = generateDomUpdate(update, varMap, innerIndent);
      lines.push(...updateLines);
    }

    // Also update DOM that depends on computeds that depend on this signal
    for (const compName of dependentComputeds) {
      const compDomUpdates = depGraph.computedToDom.get(compName) || [];
      for (const update of compDomUpdates) {
        const updateLines = generateDomUpdate(update, varMap, innerIndent);
        lines.push(...updateLines);
      }
      // If the computed feeds a data-for, call its sync function
      if (_forComputedNames?.has(compName)) {
        lines.push(`${innerIndent}$sync_for_${sanitizeVarName(compName)}();`);
      }
    }

    lines.push(`${indent}}`);
  }

  return lines;
}

// Track which computed names are used in data-for iterables
let _forComputedNames: Set<string> | null = null;

function setForComputedNames(names: Set<string>) {
  _forComputedNames = names;
}

function hasSyncFunction(signalName: string, depGraph: DependencyGraph): boolean {
  const domUpdates = depGraph.signalToDom.get(signalName) || [];
  const compDeps = depGraph.signalToComputed.get(signalName) || [];
  if (domUpdates.length > 0) return true;
  for (const compName of compDeps) {
    const compDom = depGraph.computedToDom.get(compName) || [];
    if (compDom.length > 0) return true;
    // Check if the computed feeds a data-for
    if (_forComputedNames?.has(compName)) return true;
  }
  return false;
}

// ── DOM Update Generation ──

function generateDomUpdate(
  update: DomUpdate,
  varMap: Map<string, string>,
  indent: string,
): string[] {
  const $var = update.selector ? (varMap.get(update.selector) || '$el') : '$el';
  const expr = stripSignalAccessors(update.expression);

  switch (update.directive) {
    case 'text':
      return [`${indent}${$var}.text(${expr});`];

    case 'html':
      return [`${indent}${$var}.html(${expr});`];

    case 'show':
      return [`${indent}${$var}.toggle(!!( ${expr} ));`];

    case 'hide':
      return [`${indent}${$var}.toggle(!( ${expr} ));`];

    case 'class': {
      const className = update.arg?.split('.')[0] || '';
      return [`${indent}${$var}.toggleClass('${className}', !!( ${expr} ));`];
    }

    case 'attr': {
      const attrName = update.arg || '';
      return [
        `${indent}var _v = ${expr};`,
        `${indent}if (_v == null || _v === false) { ${$var}.removeAttr('${attrName}'); }`,
        `${indent}else { ${$var}.attr('${attrName}', _v === true ? '' : String(_v)); }`,
      ];
    }

    case 'prop': {
      const propName = update.arg || '';
      return [`${indent}${$var}.prop('${propName}', ${expr});`];
    }

    case 'css': {
      const cssProp = (update.arg || '').replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
      return [`${indent}${$var}.css('${cssProp}', ${expr});`];
    }

    case 'if':
      return generateIfUpdate($var, expr, indent);

    case 'for':
      // Handled separately by generateForBindings
      return [];

    default:
      return [`${indent}// TODO: ${update.directive} directive`];
  }
}

function generateIfUpdate($var: string, expr: string, indent: string): string[] {
  return [
    `${indent}if (${expr}) {`,
    `${indent}  if (!${$var}._rendered) {`,
    `${indent}    ${$var}._rendered = ${$var}._tpl.clone();`,
    `${indent}    ${$var}._placeholder.after(${$var}._rendered);`,
    `${indent}  }`,
    `${indent}} else {`,
    `${indent}  if (${$var}._rendered) {`,
    `${indent}    ${$var}._rendered.remove();`,
    `${indent}    ${$var}._rendered = null;`,
    `${indent}  }`,
    `${indent}}`,
  ];
}

// ── Event Binding Generation ──

function generateEventBindings(
  directives: DirectiveTree,
  analysis: ScopeAnalysis,
  depGraph: DependencyGraph,
  indent: string,
  innerIndent: string,
  varMap: Map<string, string>,
): string[] {
  const lines: string[] = [];

  for (const element of directives.elements) {
    // Skip data-for elements — their event bindings are inside the for loop
    if (element.forInfo) continue;

    for (const directive of element.directives) {
      if (directive.name !== 'on') continue;

      const $var = element.selector ? (varMap.get(element.selector) || '$el') : '$el';
      const parts = (directive.arg || '').split('.');
      const eventName = parts[0];
      const modifiers = parts.slice(1);

      // Find which method this calls (simple identifier)
      const isSimpleMethodCall = /^[a-zA-Z_$][\w$]*$/.test(directive.expression);
      const method = isSimpleMethodCall
        ? analysis.methods.find(m => m.name === directive.expression)
        : null;

      // For non-method expressions, check inline writes
      const syncsNeeded = new Set<string>();
      if (!method) {
        const inlineWrites = findInlineExpressionWrites(directive.expression, analysis);
        for (const sig of inlineWrites) {
          if (hasSyncFunction(sig, depGraph)) {
            syncsNeeded.add(sig);
          }
        }
      }
      // Note: method syncs are handled inside the compiled method function itself

      // Generate the event handler
      lines.push(`${indent}${$var}.on('${eventName}', function(e) {`);

      // Modifiers
      if (modifiers.includes('prevent')) {
        lines.push(`${innerIndent}e.preventDefault();`);
      }
      if (modifiers.includes('stop')) {
        lines.push(`${innerIndent}e.stopPropagation();`);
      }
      if (modifiers.includes('self')) {
        lines.push(`${innerIndent}if (e.target !== this) return;`);
      }

      // Key modifiers
      const keyMap: Record<string, string> = {
        enter: 'Enter', escape: 'Escape', space: ' ', tab: 'Tab',
        'arrow-up': 'ArrowUp', 'arrow-down': 'ArrowDown',
        'arrow-left': 'ArrowLeft', 'arrow-right': 'ArrowRight',
        backspace: 'Backspace', delete: 'Delete',
      };
      for (const mod of modifiers) {
        if (mod in keyMap) {
          lines.push(`${innerIndent}if (e.originalEvent && e.originalEvent.key !== '${keyMap[mod]}') return;`);
        }
      }
      if (modifiers.includes('shift')) lines.push(`${innerIndent}if (!e.shiftKey) return;`);
      if (modifiers.includes('ctrl')) lines.push(`${innerIndent}if (!e.ctrlKey) return;`);
      if (modifiers.includes('alt')) lines.push(`${innerIndent}if (!e.altKey) return;`);
      if (modifiers.includes('meta')) lines.push(`${innerIndent}if (!e.metaKey) return;`);

      // Handler body
      if (method) {
        // Method call — call the compiled function
        lines.push(`${innerIndent}${method.name}();`);
      } else {
        // Expression statement (e.g., "count++", "selectDate(day.date)")
        const compiledExpr = compileInlineExpression(directive.expression, analysis);
        lines.push(`${innerIndent}${compiledExpr};`);
        // Call syncs after inline state mutation
        for (const sig of syncsNeeded) {
          lines.push(`${innerIndent}$sync_${sig}();`);
        }
      }

      lines.push(`${indent}});`);
    }
  }

  return lines;
}

// ── data-val Two-Way Binding ──

function generateValBindings(
  directives: DirectiveTree,
  analysis: ScopeAnalysis,
  depGraph: DependencyGraph,
  indent: string,
  innerIndent: string,
  varMap: Map<string, string>,
): string[] {
  const lines: string[] = [];

  for (const element of directives.elements) {
    for (const directive of element.directives) {
      if (directive.name !== 'val') continue;

      const $var = element.selector ? (varMap.get(element.selector) || '$el') : '$el';
      const signalName = directive.expression;
      const modifiers = directive.arg ? directive.arg.split('.') : [];
      const isLazy = modifiers.includes('lazy');
      const isTrim = modifiers.includes('trim');
      const isNumber = modifiers.includes('number');
      const debounceIdx = modifiers.indexOf('debounce');
      const debounceMs = debounceIdx >= 0 ? parseInt(modifiers[debounceIdx + 1] || '250', 10) : 0;
      const events = isLazy ? 'change' : 'input change';

      if (debounceMs > 0) {
        lines.push(`${indent}var _debounce_${signalName};`);
        lines.push(`${indent}${$var}.on('${events}', function() {`);
        lines.push(`${innerIndent}clearTimeout(_debounce_${signalName});`);
        lines.push(`${innerIndent}var _this = this;`);
        lines.push(`${innerIndent}_debounce_${signalName} = setTimeout(function() {`);
        lines.push(`${innerIndent}  var v = $(_this).val();`);
        if (isNumber) lines.push(`${innerIndent}  v = Number(v);`);
        if (isTrim) lines.push(`${innerIndent}  if (typeof v === 'string') v = v.trim();`);
        lines.push(`${innerIndent}  ${signalName} = v;`);
        if (hasSyncFunction(signalName, depGraph)) {
          lines.push(`${innerIndent}  $sync_${signalName}();`);
        }
        lines.push(`${innerIndent}}, ${debounceMs});`);
        lines.push(`${indent}});`);
      } else {
        lines.push(`${indent}${$var}.on('${events}', function() {`);
        lines.push(`${innerIndent}var v = $(this).val();`);
        if (isNumber) lines.push(`${innerIndent}v = Number(v);`);
        if (isTrim) lines.push(`${innerIndent}if (typeof v === 'string') v = v.trim();`);
        lines.push(`${innerIndent}${signalName} = v;`);
        if (hasSyncFunction(signalName, depGraph)) {
          lines.push(`${innerIndent}$sync_${signalName}();`);
        }
        lines.push(`${indent}});`);
      }
    }
  }

  return lines;
}

// ── data-for List Rendering ──

function generateForBindings(
  directives: DirectiveTree,
  analysis: ScopeAnalysis,
  depGraph: DependencyGraph,
  indent: string,
  _innerIndent: string,
  varMap: Map<string, string>,
): string[] {
  const lines: string[] = [];

  for (const element of directives.elements) {
    if (!element.forInfo) continue;

    const { itemVar, indexVar, iterableExpr } = element.forInfo;
    const keyExpr = element.keyExpr;
    const $var = element.selector ? (varMap.get(element.selector) || '$el') : '$el';
    const syncName = sanitizeVarName(iterableExpr);
    const ii = indent + '  ';
    const iii = ii + '  ';
    const iiii = iii + '  ';

    // Collect child directives (directives on elements inside the for template)
    // Also collect the data-on directives on the for element itself (excluding the for directive)
    const selfDirectives = element.directives.filter(d => d.name !== 'for' && d.name !== 'ref');
    const childElements = element.children || [];

    lines.push(`${indent}function $sync_for_${syncName}() {`);
    lines.push(`${ii}var items = ${iterableExpr};`);
    lines.push(`${ii}var $container = ${$var}.parent();`);

    if (keyExpr) {
      // Keyed reconciliation
      lines.push(`${ii}var oldMap = new Map();`);
      lines.push(`${ii}$container.children('[data-kid]').each(function() {`);
      lines.push(`${iii}oldMap.set(String($(this).data('kid')), $(this));`);
      lines.push(`${ii}});`);
      lines.push(`${ii}var $fragment = $(document.createDocumentFragment());`);
      lines.push(`${ii}for (var _i = 0; _i < items.length; _i++) {`);
      lines.push(`${iii}var ${itemVar} = items[_i];`);
      if (indexVar) lines.push(`${iii}var ${indexVar} = _i;`);
      lines.push(`${iii}var _key = String(${keyExpr});`);
      lines.push(`${iii}var $row = oldMap.get(_key);`);
      lines.push(`${iii}if (!$row) {`);
      lines.push(`${iiii}$row = $('<div>');`);
      lines.push(`${iii}}`);
      lines.push(`${iii}$row.attr('data-kid', _key);`);

      // Apply self directives (on the for element itself, e.g. data-attr:class)
      for (const d of selfDirectives) {
        const itemLines = generateForItemDirective(d, '$row', iii);
        lines.push(...itemLines);
      }
      // Apply child element directives
      for (const child of childElements) {
        for (const d of child.directives) {
          const childSel = child.selector
            ? `$row.find('${escapeSelector(child.selector)}')`
            : '$row';
          const itemLines = generateForItemDirective(d, childSel, iii);
          lines.push(...itemLines);
        }
      }

      lines.push(`${iii}$fragment.append($row);`);
      lines.push(`${iii}oldMap.delete(_key);`);
      lines.push(`${ii}}`);
      lines.push(`${ii}oldMap.forEach(function($old) { $old.remove(); });`);
      lines.push(`${ii}$container.empty().append($fragment);`);
    } else {
      // Simple rebuild
      lines.push(`${ii}$container.empty();`);
      lines.push(`${ii}for (var _i = 0; _i < items.length; _i++) {`);
      lines.push(`${iii}var ${itemVar} = items[_i];`);
      if (indexVar) lines.push(`${iii}var ${indexVar} = _i;`);
      lines.push(`${iii}var $row = $('<div>');`);

      for (const d of selfDirectives) {
        const itemLines = generateForItemDirective(d, '$row', iiii);
        lines.push(...itemLines);
      }
      for (const child of childElements) {
        for (const d of child.directives) {
          const childSel = child.selector
            ? `$row.find('${escapeSelector(child.selector)}')`
            : '$row';
          const itemLines = generateForItemDirective(d, childSel, iiii);
          lines.push(...itemLines);
        }
      }

      lines.push(`${iii}$container.append($row);`);
      lines.push(`${ii}}`);
    }

    lines.push(`${indent}}`);
  }

  return lines;
}

function generateForItemDirective(
  directive: { name: string; arg: string | null; expression: string },
  $target: string,
  indent: string,
): string[] {
  const expr = directive.expression;

  switch (directive.name) {
    case 'text':
      return [`${indent}${$target}.text(${expr});`];
    case 'html':
      return [`${indent}${$target}.html(${expr});`];
    case 'class': {
      const className = directive.arg?.split('.')[0] || '';
      return [`${indent}${$target}.toggleClass('${className}', !!(${expr}));`];
    }
    case 'show':
      return [`${indent}${$target}.toggle(!!(${expr}));`];
    case 'hide':
      return [`${indent}${$target}.toggle(!(${expr}));`];
    case 'prop': {
      const propName = directive.arg || '';
      return [`${indent}${$target}.prop('${propName}', ${expr});`];
    }
    case 'attr': {
      const attrName = directive.arg || '';
      return [`${indent}${$target}.attr('${attrName}', ${expr});`];
    }
    case 'css': {
      const cssProp = (directive.arg || '').replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
      return [`${indent}${$target}.css('${cssProp}', ${expr});`];
    }
    case 'on': {
      const parts = (directive.arg || '').split('.');
      const eventName = parts[0];
      return [`${indent}${$target}.on('${eventName}', function(e) { ${expr}; });`];
    }
    default:
      return [];
  }
}

// ── Method Compilation ──

/**
 * Compile a method body into plain JS (no signals).
 * Transforms signal writes into plain variable assignments.
 */
function compileMethodBody(
  method: { name: string; source: string; writes: string[]; params: string[] },
  analysis: ScopeAnalysis,
  indent: string,
): string[] {
  let body = method.source;

  // Extract the function body from the source
  // Detect if this is a top-level arrow function by checking for => BEFORE any {
  const firstBrace = body.indexOf('{');
  const arrowIdx = body.indexOf('=>');
  const isArrow = arrowIdx >= 0 && (firstBrace < 0 || arrowIdx < firstBrace);

  if (isArrow) {
    body = body.slice(arrowIdx + 2).trim();
    if (body.startsWith('{') && body.endsWith('}')) {
      body = body.slice(1, -1).trim();
    }
  } else if (firstBrace >= 0) {
    // Function declaration or expression: find the opening { and match its closing }
    let depth = 0;
    let end = firstBrace;
    for (let i = firstBrace; i < body.length; i++) {
      if (body[i] === '{') depth++;
      if (body[i] === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    body = body.slice(firstBrace + 1, end).trim();
  }

  // Transform signal operations to plain variable operations
  body = compileSignalOps(body, analysis);

  // Split into lines, preserving indentation and block structure
  const lines = body.split('\n').map(l => l.trim()).filter(l => l);
  return lines.map(l => `${indent}${l}`);
}

/**
 * Split code into statements, preserving blocks (if/else, for, etc.)
 */
function splitStatements(code: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = '';

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{') depth++;
    if (ch === '}') depth--;

    if (ch === ';' && depth === 0) {
      const stmt = current.trim();
      if (stmt) result.push(stmt + ';');
      current = '';
    } else if (ch === '}' && depth === 0) {
      current += ch;
      const stmt = current.trim();
      if (stmt) result.push(stmt);
      current = '';
    } else {
      current += ch;
    }
  }

  const remaining = current.trim();
  if (remaining) {
    // Add semicolon if it's an expression statement
    result.push(remaining.endsWith(';') || remaining.endsWith('}') ? remaining : remaining + ';');
  }

  return result;
}

/**
 * Compile signal operations to plain variable operations.
 */
function compileSignalOps(code: string, analysis: ScopeAnalysis): string {
  const signalNames = new Set(analysis.signals.map(s => s.name));

  let result = code;

  for (const name of signalNames) {
    // General update: signal.update(param => expr)
    // Use a manual approach to correctly handle nested parens
    let idx: number;
    while ((idx = result.indexOf(`${name}.update(`)) !== -1) {
      // Find the matching close paren
      const start = idx + name.length + '.update('.length;
      let depth = 1;
      let end = start;
      while (end < result.length && depth > 0) {
        if (result[end] === '(') depth++;
        if (result[end] === ')') depth--;
        end++;
      }
      const inner = result.slice(start, end - 1).trim(); // content inside .update(...)
      // Parse arrow: param => expr
      const arrowMatch = inner.match(/^(\w+)\s*=>\s*([\s\S]+)$/);
      if (arrowMatch) {
        const param = arrowMatch[1];
        const expr = arrowMatch[2].trim();
        // Check for simple increment: param + 1
        if (new RegExp(`^${param}\\s*\\+\\s*1$`).test(expr)) {
          result = result.slice(0, idx) + `${name}++` + result.slice(end);
        }
        // Check for simple decrement: param - 1
        else if (new RegExp(`^${param}\\s*-\\s*1$`).test(expr)) {
          result = result.slice(0, idx) + `${name}--` + result.slice(end);
        }
        else {
          // Replace param references with signal name
          const compiled = expr.replace(new RegExp(`\\b${param}\\b`, 'g'), name);
          result = result.slice(0, idx) + `${name} = ${compiled}` + result.slice(end);
        }
      } else {
        break; // Can't parse — leave it
      }
    }

    // signal.value = x → signal = x
    result = result.replace(
      new RegExp(`${escapeRegExp(name)}\\.value\\s*=`, 'g'),
      `${name} =`,
    );

    // signal.value++ → signal++
    result = result.replace(
      new RegExp(`${escapeRegExp(name)}\\.value\\+\\+`, 'g'),
      `${name}++`,
    );
    // signal.value-- → signal--
    result = result.replace(
      new RegExp(`${escapeRegExp(name)}\\.value--`, 'g'),
      `${name}--`,
    );

    // signal.value (reads) → signal
    result = result.replace(
      new RegExp(`${escapeRegExp(name)}\\.value`, 'g'),
      name,
    );

    // signal.peek() → signal
    result = result.replace(
      new RegExp(`${escapeRegExp(name)}\\.peek\\(\\)`, 'g'),
      name,
    );
  }

  return result;
}

/**
 * Compile an inline expression (like "count++" in data-on:click="count++")
 */
function compileInlineExpression(expr: string, analysis: ScopeAnalysis): string {
  return compileSignalOps(expr, analysis);
}

/**
 * Find which signals are written by an inline expression.
 */
function findInlineExpressionWrites(expr: string, analysis: ScopeAnalysis): string[] {
  const writes: string[] = [];
  const signalNames = new Set(analysis.signals.map(s => s.name));

  for (const name of signalNames) {
    if (new RegExp(`\\b${escapeRegExp(name)}\\b\\s*[+\\-*/]?=`).test(expr)) writes.push(name);
    if (new RegExp(`${escapeRegExp(name)}\\s*\\+\\+|\\+\\+\\s*${escapeRegExp(name)}`).test(expr)) writes.push(name);
    if (new RegExp(`${escapeRegExp(name)}\\s*--|--\\s*${escapeRegExp(name)}`).test(expr)) writes.push(name);
    if (new RegExp(`${escapeRegExp(name)}\\.update\\(`).test(expr)) writes.push(name);
    if (new RegExp(`${escapeRegExp(name)}\\.value\\s*=`).test(expr)) writes.push(name);
  }

  return [...new Set(writes)];
}

/**
 * Compile an initial value, handling data-* attribute reads.
 */
function compileInitialValue(name: string, initialValue: string, _indent: string): string {
  // Check if initial value references initial?.xxx or initial.xxx with nullish coalescing
  const initMatch = initialValue.match(/^initial\??\.(\w+)\s*\?\?\s*(.+)$/);
  if (initMatch) {
    const attrName = initMatch[1];
    let fallback = initMatch[2].trim();
    // Resolve references to factory-local variables (like `now`) inline
    fallback = fallback.replace(/\bnow\b/g, 'new Date()');
    return `$el.data('${attrName}') != null ? $el.data('${attrName}') : ${fallback}`;
  }
  // Resolve `now` references for non-initial values too
  return initialValue.replace(/\bnow\b/g, 'new Date()');
}

// ── Utility ──

function escapeSelector(sel: string): string {
  return sel.replace(/'/g, "\\'");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
