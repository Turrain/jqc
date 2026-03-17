/**
 * JQC Compiler — Vite Plugin
 *
 * Transforms JQC scope registrations + HTML directives into pure jQuery
 * at build time. Zero runtime in production.
 *
 * Usage:
 * ```ts
 * // vite.config.ts
 * import { jqcVitePlugin } from 'jqc/compiler';
 *
 * export default defineConfig({
 *   plugins: [jqcVitePlugin()],
 * });
 * ```
 */

import type { Plugin } from 'vite';
import { compile } from './index';
import type { CompilerOptions } from './types';

export interface JqcPluginOptions extends CompilerOptions {
  /** File patterns to include (default: ['**\/*.html']) */
  include?: string[];
  /** File patterns to exclude */
  exclude?: string[];
}

/**
 * Vite plugin that compiles JQC scopes to pure jQuery at build time.
 *
 * The plugin works in two phases:
 * 1. Collects HTML files and extracts directive trees
 * 2. Transforms JS/TS files containing jqc.scope() calls
 */
export function jqcVitePlugin(pluginOptions: JqcPluginOptions = {}): Plugin {
  const { include, exclude, ...compilerOptions } = pluginOptions;

  // Collected HTML content from index.html and other HTML files
  const htmlContents = new Map<string, string>();
  // Collected JS scope registrations
  const jsContents = new Map<string, string>();

  return {
    name: 'jqc-compiler',
    enforce: 'pre',

    // Collect HTML files for directive extraction
    transformIndexHtml: {
      order: 'pre',
      handler(html: string, ctx: { filename: string }) {
        htmlContents.set(ctx.filename, html);
        return html; // Don't modify HTML (directives stay for selector matching)
      },
    },

    // Transform JS files that contain jqc.scope()
    transform(code: string, id: string) {
      // Only process JS/TS files
      if (!/\.[jt]sx?$/.test(id)) return null;
      // Skip node_modules
      if (id.includes('node_modules')) return null;
      // Only process files that contain jqc.scope
      if (!code.includes('jqc.scope')) return null;

      // Collect all available HTML
      const allHtml = Array.from(htmlContents.values()).join('\n');
      if (!allHtml) {
        // No HTML collected yet — can't compile
        return null;
      }

      try {
        const outputs = compile(allHtml, code, compilerOptions);
        if (outputs.length === 0) return null;

        // Replace the original jqc.scope() calls with compiled jQuery code
        let result = code;

        // Remove JQC imports
        result = result.replace(/import\s*\{[^}]*\}\s*from\s*['"]jqc['"];?\s*/g, '');
        result = result.replace(/import\s+jqc\s+from\s*['"]jqc['"];?\s*/g, '');

        // Remove jqc.scope() calls
        result = result.replace(
          /jqc\.scope\(\s*['"][^'"]+['"]\s*,\s*(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{[\s\S]*?\}\s*\);?/g,
          '',
        );
        result = result.replace(
          /jqc\.scope\(\s*['"][^'"]+['"]\s*,\s*function\s*\([^)]*\)\s*\{[\s\S]*?\}\s*\);?/g,
          '',
        );

        // Append compiled output
        const compiledCode = outputs.map(o => o.code).join('\n\n');
        result = result.trim();
        if (result) result += '\n\n';
        result += compiledCode;

        // Log warnings
        for (const output of outputs) {
          for (const warning of output.warnings) {
            this.warn(`[jqc-compiler] ${output.scopeName}: ${warning}`);
          }
        }

        return {
          code: result,
          map: null, // TODO: source map support
        };
      } catch (err) {
        this.warn(`[jqc-compiler] Failed to compile: ${(err as Error).message}`);
        return null; // Fall back to runtime JQC
      }
    },
  };
}
