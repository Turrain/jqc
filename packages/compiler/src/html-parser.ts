/**
 * JQC Compiler — Pass 1: HTML Analysis
 *
 * Scans HTML for [data-scope] elements, collects all directive attributes
 * from descendants. Builds a directive tree per scope, stopping at nested
 * scope boundaries.
 */

import type { DirectiveInfo, DirectiveTree, ElementNode, ForInfo } from './types';

const DIRECTIVE_PREFIX = 'data-';
const DIRECTIVE_NAMES = new Set([
  'text', 'html', 'show', 'hide', 'class', 'attr', 'prop', 'css',
  'on', 'val', 'for', 'if', 'ref', 'ignore', 'cloak',
]);
const SKIP_ATTRS = new Set(['transition', 'key', 'scope', 'jqc-attached', 'jqc-css', 'jqc', 'slot', 'ignore', 'cloak']);

/**
 * Get a DOMParser instance. Uses the global DOMParser in browser/jsdom
 * environments, falls back to JSDOM in Node.
 */
function getDOMParser(): { parseFromString(html: string, type: string): Document } {
  if (typeof globalThis.DOMParser !== 'undefined') {
    return new globalThis.DOMParser();
  }
  // Node.js fallback — use JSDOM
  try {
    const { JSDOM } = require('jsdom');
    return { parseFromString: (html: string) => new JSDOM(html).window.document };
  } catch {
    throw new Error('[jqc-compiler] DOMParser not available. Install jsdom: npm i -D jsdom');
  }
}

/**
 * Parse an HTML string and extract directive trees for all [data-scope] elements.
 */
export function parseHTML(html: string): Map<string, DirectiveTree> {
  const parser = getDOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const result = new Map<string, DirectiveTree>();

  const scopeEls = doc.querySelectorAll('[data-scope]');
  for (const el of scopeEls) {
    const scopeName = el.getAttribute('data-scope')!;
    // Skip inline scope expressions (Tier 1) — only compile named scopes
    if (scopeName.includes('{') || scopeName.includes('(')) continue;

    const tree = extractDirectiveTree(el as HTMLElement, scopeName);
    result.set(scopeName, tree);
  }

  return result;
}

/**
 * Extract the directive tree for a single scope element.
 * Stops recursion at nested [data-scope] boundaries.
 */
function extractDirectiveTree(root: HTMLElement, scopeName: string): DirectiveTree {
  const expressions = new Set<string>();
  const elements = collectElements(root, root, expressions, []);

  // Build a selector for the root
  const rootSelector = `[data-scope="${scopeName}"]`;

  return { scopeName, rootSelector, elements, expressions };
}

/**
 * Recursively collect directive-bearing elements.
 * Stops at nested data-scope boundaries and data-ignore elements.
 */
function collectElements(
  el: HTMLElement,
  scopeRoot: HTMLElement,
  expressions: Set<string>,
  pathParts: string[],
): ElementNode[] {
  const result: ElementNode[] = [];

  // Parse directives on the current element (unless it's the scope root — its data-scope is not a directive)
  const directives = parseDirectives(el);
  const ref = el.getAttribute('data-ref') || undefined;

  if (directives.length > 0 || ref) {
    const selector = buildSelector(el, scopeRoot);
    const node: ElementNode = {
      selector,
      tag: el.tagName.toLowerCase(),
      directives,
      children: [],
      ref,
    };

    // Collect expressions
    for (const d of directives) {
      if (d.expression) expressions.add(d.expression);
    }

    // Check for data-for info
    const forDirective = directives.find(d => d.name === 'for');
    if (forDirective) {
      node.forInfo = parseForExpression(forDirective.expression);
      const keyAttr = el.getAttribute('data-key');
      if (keyAttr) node.keyExpr = keyAttr;
    }

    result.push(node);
  }

  // Recurse into children (skip scope boundaries, ignore, and data-for children)
  const hasFor = el.hasAttribute('data-for');
  if (!hasFor || el === scopeRoot) {
    for (const child of Array.from(el.children)) {
      const childEl = child as HTMLElement;
      // Stop at nested scopes
      if (childEl.hasAttribute('data-scope') && childEl !== scopeRoot) continue;
      // Stop at data-ignore
      if (childEl.hasAttribute('data-ignore')) continue;

      const childNodes = collectElements(childEl, scopeRoot, expressions, pathParts);
      result.push(...childNodes);
    }
  }

  return result;
}

/**
 * Parse directive attributes from a single element.
 */
function parseDirectives(el: HTMLElement): DirectiveInfo[] {
  const bindings: DirectiveInfo[] = [];

  for (const attr of Array.from(el.attributes)) {
    if (!attr.name.startsWith(DIRECTIVE_PREFIX)) continue;

    const afterPrefix = attr.name.slice(DIRECTIVE_PREFIX.length);

    // Skip non-directive data attributes
    if (SKIP_ATTRS.has(afterPrefix)) continue;
    if (afterPrefix.startsWith('transition')) continue;

    const colonIdx = afterPrefix.indexOf(':');
    let name: string;
    let arg: string | null;

    if (colonIdx >= 0) {
      name = afterPrefix.slice(0, colonIdx);
      arg = afterPrefix.slice(colonIdx + 1);
    } else {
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

    bindings.push({ attr: attr.name, name, arg, expression: attr.value });
  }

  return bindings;
}

/**
 * Build a CSS selector that uniquely identifies an element within a scope root.
 * Uses data attributes when available, falls back to tag + nth-child.
 */
function buildSelector(el: HTMLElement, scopeRoot: HTMLElement): string {
  if (el === scopeRoot) return '';

  const parts: string[] = [];
  let current: HTMLElement | null = el;

  while (current && current !== scopeRoot) {
    let part = current.tagName.toLowerCase();

    // Prefer unique identifiers
    if (current.id) {
      parts.unshift(`#${current.id}`);
      break;
    }

    // Use data-ref as unique selector
    const ref = current.getAttribute('data-ref');
    if (ref) {
      parts.unshift(`[data-ref="${ref}"]`);
      break;
    }

    // Use data-text, data-show, etc. as selectors when they help uniqueness
    const directiveAttrs = Array.from(current.attributes)
      .filter(a => a.name.startsWith('data-') && !SKIP_ATTRS.has(a.name.slice(5)))
      .map(a => `[${a.name}="${a.value}"]`);

    if (directiveAttrs.length > 0) {
      part += directiveAttrs[0];
    } else {
      // Use nth-of-type for disambiguation
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === current!.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${idx})`;
        }
      }
    }

    parts.unshift(part);
    current = current.parentElement;
    if (current === scopeRoot) break;
  }

  return parts.join(' > ');
}

/**
 * Parse a data-for expression like "item in items" or "(item, index) in items".
 */
function parseForExpression(expr: string): ForInfo | undefined {
  const match = expr.match(/^\(?(\w+)(?:\s*,\s*(\w+))?\)?\s+in\s+(.+)$/);
  if (!match) return undefined;
  return {
    itemVar: match[1],
    indexVar: match[2] || undefined,
    iterableExpr: match[3],
  };
}
