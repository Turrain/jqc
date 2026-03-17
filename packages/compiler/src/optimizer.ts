/**
 * JQC Compiler — Optimizer
 *
 * Post-codegen pass producing human-quality jQuery output.
 *
 * Optimizations:
 * 1. Merge identical $sync functions into a single render()
 * 2. Inline trivial _update_N / $sync wrappers
 * 3. Direct function references in event handlers
 * 4. jQuery chaining for consecutive ops on the same element
 * 5. var → let/const
 * 6. Clean toggle patterns (remove extra parens)
 * 7. Blank line separators between logical sections
 * 8. Remove data-attribute selectors from find() when simpler selectors work
 * 9. Fix indentation consistency
 */

export interface OptimizerOptions {
  mergeSyncs?: boolean;
  chainOps?: boolean;
  inlineTrivialSyncs?: boolean;
  sharedHelpers?: boolean;
  simplifyToggles?: boolean;
  modernSyntax?: boolean;
  cleanSelectors?: boolean;
  directFnRefs?: boolean;
  blankLines?: boolean;
}

/**
 * Optimize compiled jQuery output to human-written quality.
 */
export function optimize(code: string, options: OptimizerOptions = {}): string {
  const {
    mergeSyncs = true,
    chainOps = true,
    inlineTrivialSyncs = true,
    simplifyToggles = true,
    modernSyntax = true,
    cleanSelectors = true,
    directFnRefs = true,
    blankLines = true,
    sharedHelpers = true,
  } = options;

  let result = code;

  if (simplifyToggles) result = optimizeToggles(result);
  if (cleanSelectors) result = optimizeSelectors(result);
  if (mergeSyncs) result = mergeSyncFunctions(result);
  if (inlineTrivialSyncs) result = inlineTrivialWrappers(result);
  if (directFnRefs) result = optimizeDirectFnRefs(result);
  if (chainOps) result = optimizeChaining(result);
  if (modernSyntax) result = modernizeVars(result);
  if (blankLines) result = addBlankLines(result);

  // Final cleanup
  result = result.replace(/\n{3,}/g, '\n\n');
  return result;
}

// ── Toggle simplification ──

function optimizeToggles(code: string): string {
  // .toggle(!!( identifier )) → .toggle(!!identifier)
  code = code.replace(/\.toggle\(!!\(\s*(\w+)\s*\)\)/g, '.toggle(!!$1)');
  // .toggle(!( identifier )) → .toggle(!identifier)
  code = code.replace(/\.toggle\(!\(\s*(\w+)\s*\)\)/g, '.toggle(!$1)');
  // Clean up spacing in complex expressions: .toggle(!!( expr )) → .toggle(!!(expr))
  code = code.replace(/\.toggle\(!!\(\s+/g, '.toggle(!!(');
  code = code.replace(/\.toggle\(!\(\s+/g, '.toggle(!(');
  code = code.replace(/\s+\)\);/g, '));');
  return code;
}

// ── Selector cleanup ──

function optimizeSelectors(code: string): string {
  // Remove data-directive attributes from selectors inside $el.find('...')
  // 'div > button[data-on:click="prev"]' → 'div > button'
  code = code.replace(
    /(\$el\.find\('[^']*)\[data-(?:on|text|show|hide|class|attr|prop|css|val|if|ref)[^\]]*\]([^']*'\))/g,
    '$1$2',
  );
  // Clean up whitespace inside find() selectors only
  code = code.replace(
    /(\$el\.find\(')([^']+)('\))/g,
    (_m, pre, sel, post) => pre + sel.replace(/\s+/g, ' ').trim() + post,
  );
  return code;
}

// ── Merge identical $sync functions into render() ──

function mergeSyncFunctions(code: string): string {
  // Parse all $sync_ functions (not $sync_for_)
  const syncFns = parseSyncFunctions(code);
  if (syncFns.length < 2) return code;

  // Group syncs by their body content (identical bodies → merge)
  const bodyGroups = new Map<string, string[]>();
  for (const fn of syncFns) {
    const key = fn.body.trim();
    if (!bodyGroups.has(key)) bodyGroups.set(key, []);
    bodyGroups.get(key)!.push(fn.name);
  }

  let result = code;

  for (const [body, names] of bodyGroups) {
    if (names.length < 2) continue;

    // Create a merged function name
    const mergedName = 'render';
    // Check if 'render' is already taken
    const finalName = result.includes('function render(') ? '_render' : mergedName;

    // Find the first function definition and replace it with the merged version
    const firstFn = syncFns.find(f => f.name === names[0])!;
    const mergedDef = firstFn.fullMatch.replace(
      new RegExp(`function ${escapeRegExp(names[0])}\\(`),
      `function ${finalName}(`,
    );
    result = result.replace(firstFn.fullMatch, mergedDef);

    // Remove the duplicate function definitions
    for (let i = 1; i < names.length; i++) {
      const fn = syncFns.find(f => f.name === names[i])!;
      result = result.replace(fn.fullMatch + '\n', '');
      result = result.replace(fn.fullMatch, '');
    }

    // Replace all calls to the merged names with the unified name
    for (const name of names) {
      result = result.replace(new RegExp(`${escapeRegExp(name)}\\(\\)`, 'g'), `${finalName}()`);
    }
  }

  return result;
}

interface SyncFn {
  name: string;
  body: string;
  fullMatch: string;
}

function parseSyncFunctions(code: string): SyncFn[] {
  const results: SyncFn[] = [];
  const regex = /^(\s*)function (\$sync_(?!for_)\w+)\(\) \{/gm;
  let match;

  while ((match = regex.exec(code)) !== null) {
    const name = match[2];
    const start = match.index;
    const bodyStart = start + match[0].length;
    let depth = 1;
    let end = bodyStart;
    while (end < code.length && depth > 0) {
      if (code[end] === '{') depth++;
      if (code[end] === '}') depth--;
      end++;
    }
    const body = code.slice(bodyStart, end - 1);
    const fullMatch = code.slice(start, end);
    results.push({ name, body, fullMatch });
  }

  return results;
}

// ── Inline trivial wrappers ──

function inlineTrivialWrappers(code: string): string {
  let result = code;

  // Inline _update_N() wrappers that contain only one statement
  const updateRegex = /^(\s*)function (_update_\d+)\(\) \{ (.+) \}\s*$/gm;
  const updates: Array<{ name: string; body: string; fullMatch: string }> = [];

  let match;
  while ((match = updateRegex.exec(result)) !== null) {
    updates.push({ name: match[2], body: match[3], fullMatch: match[0] });
  }

  for (const { name, body, fullMatch } of updates) {
    const callRegex = new RegExp(`${escapeRegExp(name)}\\(\\);`, 'g');
    const callCount = (result.match(callRegex) || []).length;
    if (callCount <= 4) {
      result = result.replace(fullMatch + '\n', '');
      result = result.replace(fullMatch, '');
      result = result.replace(callRegex, body);
    }
  }

  // Inline trivial $sync_ functions (single-statement body) — but not render()
  const syncRegex = /^(\s*)function (\$sync_(?!for_)\w+)\(\) \{/gm;
  const trivialSyncs: Array<{ name: string; body: string; fullMatch: string; indent: string }> = [];

  while ((match = syncRegex.exec(result)) !== null) {
    const indent = match[1];
    const name = match[2];
    const start = match.index + match[0].length;
    let depth = 1, end = start;
    while (end < result.length && depth > 0) {
      if (result[end] === '{') depth++;
      if (result[end] === '}') depth--;
      end++;
    }
    const body = result.slice(start, end - 1).trim();
    const fullMatch = result.slice(match.index, end);
    const lines = body.split('\n').filter(l => l.trim());
    if (lines.length === 1) {
      trivialSyncs.push({ name, body: lines[0].trim(), fullMatch, indent });
    }
  }

  for (const { name, body, fullMatch } of trivialSyncs) {
    const callRegex = new RegExp(`${escapeRegExp(name)}\\(\\);`, 'g');
    const callCount = (result.match(callRegex) || []).length;
    if (callCount <= 3) {
      result = result.replace(fullMatch + '\n', '');
      result = result.replace(fullMatch, '');
      result = result.replace(new RegExp(`(\\s*)${escapeRegExp(name)}\\(\\);`, 'g'), `$1${body}`);
    }
  }

  return result;
}

// ── Direct function references in event handlers ──

function optimizeDirectFnRefs(code: string): string {
  // $btn.on('click', function(e) {\n      methodName();\n    });
  // → $btn.on('click', methodName);
  return code.replace(
    /\.on\('(\w+)', function\(e\) \{\s*(\w+)\(\);\s*\}\);/g,
    ".on('$1', $2);",
  );
}

// ── jQuery chaining ──

function optimizeChaining(code: string): string {
  const lines = code.split('\n');
  const result: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const match = line.match(/^(\s*)(\$\w+)\.(text|html|toggle|toggleClass|css|prop|attr|removeAttr|show|hide|val)\(/);

    if (!match) {
      result.push(line);
      i++;
      continue;
    }

    const indent = match[1];
    const varName = match[2];
    const chainable: string[] = [line.trim()];

    let j = i + 1;
    while (j < lines.length) {
      const nextLine = lines[j];
      const nextMatch = nextLine.match(/^(\s*)(\$\w+)\.(text|html|toggle|toggleClass|css|prop|attr|removeAttr|show|hide|val)\(/);
      if (nextMatch && nextMatch[2] === varName && nextMatch[1] === indent) {
        const methodCall = nextLine.trim().slice(varName.length);
        chainable[chainable.length - 1] = chainable[chainable.length - 1].replace(/;\s*$/, '');
        chainable.push(methodCall);
        j++;
      } else {
        break;
      }
    }

    if (chainable.length > 1) {
      const chainIndent = indent + '  ';
      result.push(indent + chainable[0].replace(/;\s*$/, ''));
      for (let k = 1; k < chainable.length; k++) {
        const isLast = k === chainable.length - 1;
        result.push(chainIndent + chainable[k].replace(/;\s*$/, '') + (isLast ? ';' : ''));
      }
      i = j;
    } else {
      result.push(line);
      i++;
    }
  }

  return result.join('\n');
}

// ── var → let/const ──

function modernizeVars(code: string): string {
  const lines = code.split('\n');
  const result: string[] = [];

  // Collect all variable names that get reassigned (anywhere in the code, not just line-start)
  const reassigned = new Set<string>();
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip var/let/const declarations
    if (/^(?:var|let|const)\s/.test(trimmed)) continue;
    // Find all assignments: varName = (not ==, not ===)
    const assignMatches = trimmed.matchAll(/\b(\w+)\s*=[^=]/g);
    for (const m of assignMatches) reassigned.add(m[1]);
    // Find all increments/decrements anywhere in the line
    const incdecMatches = trimmed.matchAll(/\b(\w+)\+\+|\+\+(\w+)|\b(\w+)--|--(\w+)/g);
    for (const m of incdecMatches) reassigned.add(m[1] || m[2] || m[3] || m[4]);
  }

  for (const line of lines) {
    let transformed = line;
    // var $el = ... → const $el = ... (jQuery refs are never reassigned)
    // var count = ... → let count = ... (state variables are reassigned)
    const varMatch = line.match(/^(\s*)var (\w+)\s*=/);
    if (varMatch) {
      const varName = varMatch[2];
      if (varName.startsWith('$') || varName.startsWith('_') || !reassigned.has(varName)) {
        transformed = line.replace(/^(\s*)var /, '$1const ');
      } else {
        transformed = line.replace(/^(\s*)var /, '$1let ');
      }
    }
    // var _i inside for loops
    transformed = transformed.replace(/for \(var /, 'for (let ');
    result.push(transformed);
  }

  return result.join('\n');
}

// ── Blank line separators ──

function addBlankLines(code: string): string {
  const lines = code.split('\n');
  const result: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const prevTrimmed = i > 0 ? lines[i - 1].trim() : '';

    // Add blank line before function declarations (not the first one after opening brace)
    if (trimmed.startsWith('function ') && prevTrimmed && prevTrimmed !== '{' &&
        !prevTrimmed.startsWith('//') && prevTrimmed !== '' &&
        !prevTrimmed.endsWith('{')) {
      result.push('');
    }

    // Add blank line before event bindings section
    if (trimmed.match(/^\$\w+\.on\(/) && prevTrimmed && !prevTrimmed.match(/^\$\w+\.on\(/) &&
        prevTrimmed !== '' && !prevTrimmed.endsWith('{')) {
      result.push('');
    }

    // Add blank line before initial render calls (first sync/render call after function defs)
    if ((trimmed.startsWith('render(') || trimmed.startsWith('$sync_')) &&
        prevTrimmed.endsWith('}') && !prevTrimmed.startsWith('$')) {
      result.push('');
    }

    result.push(line);
  }

  return result.join('\n');
}

// ── Utility ──

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
