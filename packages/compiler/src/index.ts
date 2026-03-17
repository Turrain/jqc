/**
 * JQC Compiler — Transpile to Pure jQuery (Zero Runtime)
 *
 * Statically analyzes scope factories + HTML directives, builds a dependency
 * graph, and emits pure jQuery with $sync_xxx() functions inlined at every
 * write site. Zero signals, zero effects, zero JQC runtime.
 */

export { parseHTML } from './html-parser';
export { analyzeJS, stripSignalAccessors } from './js-analyzer';
export { buildDependencyGraph } from './dep-graph';
export { generateCode } from './codegen';
export { jqcVitePlugin } from './vite-plugin';
export { optimize } from './optimizer';
export type { OptimizerOptions } from './optimizer';

export type {
  DirectiveInfo, DirectiveTree, ElementNode, ForInfo,
  SignalInfo, ComputedInfo, MethodInfo, StaticInfo, ScopeAnalysis, WriteSite,
  DependencyGraph, DomUpdate,
  CompilerOutput, CompilerOptions,
} from './types';

import { parseHTML } from './html-parser';
import { analyzeJS } from './js-analyzer';
import { buildDependencyGraph } from './dep-graph';
import { generateCode } from './codegen';
import { optimize } from './optimizer';
import type { CompilerOptions, CompilerOutput } from './types';

/**
 * Compile a JQC scope from HTML + JS source into pure jQuery output.
 *
 * @param html - HTML string containing [data-scope] elements
 * @param js - JS/TS source containing jqc.scope() registrations
 * @param options - Compiler options
 * @returns Array of compiled outputs (one per scope)
 */
export function compile(
  html: string,
  js: string,
  options: CompilerOptions = {},
): CompilerOutput[] {
  const directiveTrees = parseHTML(html);
  const scopeAnalyses = analyzeJS(js);
  const outputs: CompilerOutput[] = [];

  for (const [scopeName, directives] of directiveTrees) {
    const analysis = scopeAnalyses.get(scopeName);
    if (!analysis) {
      outputs.push({
        code: `// Warning: no jqc.scope('${scopeName}', ...) found in JS source`,
        scopeName,
        warnings: [`No scope factory found for "${scopeName}"`],
      });
      continue;
    }

    const depGraph = buildDependencyGraph(directives, analysis);
    const output = generateCode(directives, analysis, depGraph, options);
    if (options.optimize !== false) {
      output.code = optimize(output.code);
    }
    outputs.push(output);
  }

  return outputs;
}
