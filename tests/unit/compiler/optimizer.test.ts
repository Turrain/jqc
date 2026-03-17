import { describe, it, expect } from 'vitest';
import { optimize } from '../../../packages/compiler/src/optimizer';
import { compile } from '../../../packages/compiler/src/index';

describe('Optimizer', () => {
  describe('toggle simplification', () => {
    it('cleans up toggle double-bang spacing', () => {
      const input = `$span.toggle(!!( visible ));`;
      const result = optimize(input);
      expect(result).toContain('.toggle(!!visible)');
    });

    it('cleans up negation spacing', () => {
      const input = `$span.toggle(!( hidden ));`;
      const result = optimize(input);
      expect(result).toContain('.toggle(!hidden)');
    });
  });

  describe('jQuery chaining', () => {
    it('chains consecutive operations on the same element', () => {
      const input = [
        '    $span.text(count);',
        '    $span.toggleClass(\'active\', !!isActive);',
        '    $span.toggle(!!visible);',
      ].join('\n');

      const result = optimize(input);
      // Should chain: $span.text(count).toggleClass(...).toggle(...);
      expect(result).toContain('.text(count)');
      expect(result).toContain('.toggleClass(');
      // Lines for same variable should be fewer (chained)
      const lines = result.split('\n').filter(l => l.includes('$span'));
      expect(lines.length).toBeLessThan(3);
    });

    it('does not chain operations on different elements', () => {
      const input = [
        '    $span.text(count);',
        '    $div.toggle(!!visible);',
      ].join('\n');

      const result = optimize(input);
      expect(result.split('\n').filter(l => l.trim()).length).toBe(2);
    });
  });

  describe('trivial sync inlining', () => {
    it('inlines a sync function with a single statement', () => {
      const input = [
        '    function $sync_x() {',
        '      $span.text(x);',
        '    }',
        '    $sync_x();',
        '    $btn.on(\'click\', function(e) {',
        '      x++;',
        '      $sync_x();',
        '    });',
      ].join('\n');

      const result = optimize(input);
      // Function definition should be removed
      expect(result).not.toContain('function $sync_x');
      // Calls should be replaced with the body
      expect(result.match(/\$span\.text\(x\)/g)!.length).toBe(2);
    });

    it('does not inline sync functions with multiple statements', () => {
      const input = [
        '    function $sync_count() {',
        '      var doubled = count * 2;',
        '      $span.text(doubled);',
        '    }',
        '    $sync_count();',
      ].join('\n');

      const result = optimize(input);
      // Should keep the function
      expect(result).toContain('function $sync_count');
    });
  });

  describe('sync merging', () => {
    it('merges identical $sync functions into render()', () => {
      const input = [
        '    function $sync_first() {',
        '      var fullName = first + " " + last;',
        '      $span.text(fullName);',
        '    }',
        '    function $sync_last() {',
        '      var fullName = first + " " + last;',
        '      $span.text(fullName);',
        '    }',
      ].join('\n');

      const result = optimize(input);
      // Should merge into a single render() function
      expect(result).toContain('function render()');
      // Should not have duplicate functions
      expect(result).not.toContain('$sync_last');
    });
  });
});

describe('Optimizer integration with compile()', () => {
  it('optimized output is cleaner than unoptimized', () => {
    const html = `
      <div data-scope="opt">
        <span data-text="count"></span>
        <button data-on:click="inc">+</button>
      </div>
    `;
    const js = `
      jqc.scope('opt', ($el) => {
        const count = signal(0);
        return { count, inc: () => count.update(n => n + 1) };
      });
    `;

    const optimized = compile(html, js, { optimize: true });
    const unoptimized = compile(html, js, { optimize: false });

    // Optimized should be no longer than unoptimized
    expect(optimized[0].code.length).toBeLessThanOrEqual(unoptimized[0].code.length);
    // Both should be valid (contain key patterns)
    expect(optimized[0].code).toContain('.text(count)');
    expect(unoptimized[0].code).toContain('.text(count)');
  });

  it('multi-signal expression optimization produces clean output', () => {
    const html = `
      <div data-scope="names">
        <span data-text="first + ' ' + last"></span>
      </div>
    `;
    const js = `
      jqc.scope('names', ($el) => {
        const first = signal('John');
        const last = signal('Doe');
        return { first, last };
      });
    `;

    const optimized = compile(html, js, { optimize: true });
    const unoptimized = compile(html, js, { optimize: false });
    const optCode = optimized[0].code;
    const rawCode = unoptimized[0].code;

    // Optimized should be no longer than raw
    expect(optCode.length).toBeLessThanOrEqual(rawCode.length);
    // Both should update the text
    expect(optCode).toContain('.text(');
    expect(optCode).toContain("first + ' ' + last");
  });

  it('optimizer cleans toggle patterns', () => {
    const html = `
      <div data-scope="tog">
        <span data-show="visible"></span>
      </div>
    `;
    const js = `
      jqc.scope('tog', ($el) => {
        const visible = signal(true);
        return { visible };
      });
    `;

    const outputs = compile(html, js, { optimize: true });
    const code = outputs[0].code;
    // Should be clean toggle, not .toggle(!!( visible ))
    expect(code).toContain('.toggle(!!visible)');
    expect(code).not.toContain('!!( ');
  });
});
