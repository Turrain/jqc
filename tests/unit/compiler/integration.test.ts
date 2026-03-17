import { describe, it, expect } from 'vitest';
import { compile } from '../../../packages/compiler/src/index';

describe('Compiler Integration', () => {
  it('compiles a counter scope to pure jQuery', () => {
    const html = `
      <div data-scope="counter">
        <span data-text="count"></span>
        <button data-on:click="inc">+</button>
      </div>
    `;
    const js = `
      jqc.scope('counter', ($el, $refs, initial) => {
        const count = signal(initial?.count ?? 0);
        return {
          count,
          inc: () => count.update(n => n + 1),
        };
      });
    `;

    const outputs = compile(html, js);
    expect(outputs.length).toBe(1);
    const output = outputs[0];
    expect(output.scopeName).toBe('counter');

    const code = output.code;

    // Should contain jQuery ready wrapper
    expect(code).toContain('$(function()');
    // Should select the scope element
    expect(code).toContain('[data-scope="counter"]');
    // Should declare state as variable (let or var)
    expect(code).toMatch(/(?:var|let) count =/);
    // Should contain .text() call for DOM update
    expect(code).toContain('.text(count)');
    // Should have event binding
    expect(code).toContain(".on('click'");
    // Should increment count in handler
    expect(code).toMatch(/count\s*=\s*count\s*\+\s*1|count\+\+/);

    // Should NOT contain JQC runtime references
    expect(code).not.toContain('signal(');
    expect(code).not.toContain('effect(');
    expect(code).not.toContain('.value');
    expect(code).not.toContain('import');
  });

  it('compiles a counter scope with $sync preserved (no optimize)', () => {
    const html = `
      <div data-scope="counter2">
        <span data-text="count"></span>
        <span data-show="count > 0"></span>
        <button data-on:click="inc">+</button>
      </div>
    `;
    const js = `
      jqc.scope('counter2', ($el, $refs, initial) => {
        const count = signal(initial?.count ?? 0);
        return {
          count,
          inc: () => count.update(n => n + 1),
        };
      });
    `;

    const outputs = compile(html, js, { optimize: false });
    const code = outputs[0].code;

    // With optimizer off, $sync function should be preserved
    expect(code).toContain('function $sync_count()');
    expect(code).toContain('$sync_count()');
  });

  it('compiles computed values inline into $sync', () => {
    const html = `
      <div data-scope="calc">
        <span data-text="doubled"></span>
      </div>
    `;
    const js = `
      jqc.scope('calc', ($el) => {
        const count = signal(0);
        const doubled = computed(() => count.value * 2);
        return { count, doubled };
      });
    `;

    const outputs = compile(html, js, { optimize: false });
    const code = outputs[0].code;

    // Computed should be inlined in the sync function
    expect(code).toContain('$sync_count');
    expect(code).toContain('var doubled = count * 2');
    expect(code).toContain('.text(doubled)');
  });

  it('compiles data-show directive', () => {
    const html = `
      <div data-scope="vis">
        <span data-show="visible"></span>
      </div>
    `;
    const js = `
      jqc.scope('vis', ($el) => {
        const visible = signal(true);
        return { visible };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    // Optimizer cleans toggle spacing
    expect(code).toContain('.toggle(!!visible)');
  });

  it('compiles data-class directive', () => {
    const html = `
      <div data-scope="cls">
        <span data-class:active="isActive"></span>
      </div>
    `;
    const js = `
      jqc.scope('cls', ($el) => {
        const isActive = signal(false);
        return { isActive };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain("toggleClass('active'");
  });

  it('compiles data-attr directive', () => {
    const html = `
      <div data-scope="attrs">
        <a data-attr:href="url">link</a>
      </div>
    `;
    const js = `
      jqc.scope('attrs', ($el) => {
        const url = signal('https://example.com');
        return { url };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain("attr('href'");
    expect(code).toContain("removeAttr('href')");
  });

  it('compiles data-val two-way binding', () => {
    const html = `
      <div data-scope="form">
        <input data-val="search" />
        <span data-text="search"></span>
      </div>
    `;
    const js = `
      jqc.scope('form', ($el) => {
        const search = signal('');
        return { search };
      });
    `;

    const outputs = compile(html, js, { optimize: false });
    const code = outputs[0].code;
    // Should have input listener
    expect(code).toContain("on('input change'");
    expect(code).toContain('search =');
    expect(code).toContain('$sync_search');
  });

  it('compiles event modifiers', () => {
    const html = `
      <div data-scope="mods">
        <button data-on:click.prevent.stop="submit">Go</button>
      </div>
    `;
    const js = `
      jqc.scope('mods', ($el) => {
        const done = signal(false);
        return {
          done,
          submit: () => { done.value = true; },
        };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain('e.preventDefault()');
    expect(code).toContain('e.stopPropagation()');
  });

  it('compiles inline expression handlers (count++)', () => {
    const html = `
      <div data-scope="inline">
        <span data-text="count"></span>
        <button data-on:click="count++">+</button>
      </div>
    `;
    const js = `
      jqc.scope('inline', ($el) => {
        const count = signal(0);
        return { count };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain('count++');
    // After optimization, the sync may be inlined — check for .text(count) instead
    expect(code).toContain('.text(count)');
  });

  it('compiles data-hide as inverse toggle', () => {
    const html = `
      <div data-scope="h">
        <span data-hide="hidden"></span>
      </div>
    `;
    const js = `
      jqc.scope('h', ($el) => {
        const hidden = signal(false);
        return { hidden };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    // Optimizer cleans toggle spacing
    expect(code).toContain('.toggle(!hidden)');
  });

  it('compiles data-prop directive', () => {
    const html = `
      <div data-scope="p">
        <input data-prop:disabled="isDisabled" />
      </div>
    `;
    const js = `
      jqc.scope('p', ($el) => {
        const isDisabled = signal(false);
        return { isDisabled };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain("prop('disabled'");
  });

  it('compiles data-css directive', () => {
    const html = `
      <div data-scope="style">
        <div data-css:background-color="bgColor"></div>
      </div>
    `;
    const js = `
      jqc.scope('style', ($el) => {
        const bgColor = signal('red');
        return { bgColor };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    expect(code).toContain("css('backgroundColor'");
  });

  it('handles multi-signal expressions', () => {
    const html = `
      <div data-scope="multi">
        <span data-text="first + ' ' + last"></span>
      </div>
    `;
    const js = `
      jqc.scope('multi', ($el) => {
        const first = signal('John');
        const last = signal('Doe');
        return { first, last };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;
    // Both signals should produce DOM updates for the same expression
    expect(code).toContain("first + ' ' + last");
    // With optimizer, may have shared helper or inlined - just verify the text update exists
    expect(code).toContain('.text(');
  });

  it('warns when JS scope is missing for an HTML scope', () => {
    const html = `
      <div data-scope="missing">
        <span data-text="val"></span>
      </div>
    `;
    const js = `// no scope registration`;

    const outputs = compile(html, js);
    expect(outputs[0].warnings.length).toBeGreaterThan(0);
    expect(outputs[0].warnings[0]).toContain('missing');
  });

  it('respects wrapInReady option', () => {
    const html = `
      <div data-scope="nowrap">
        <span data-text="x"></span>
      </div>
    `;
    const js = `
      jqc.scope('nowrap', ($el) => {
        const x = signal(0);
        return { x };
      });
    `;

    const outputs = compile(html, js, { wrapInReady: false });
    const code = outputs[0].code;
    expect(code).not.toMatch(/^\$\(function\(\)/);
  });

  it('respects comments option', () => {
    const html = `
      <div data-scope="commented">
        <span data-text="x"></span>
        <span data-show="x > 0"></span>
      </div>
    `;
    const js = `
      jqc.scope('commented', ($el) => {
        const x = signal(0);
        return { x };
      });
    `;

    const withComments = compile(html, js, { comments: true, optimize: false });
    expect(withComments[0].code).toContain('// State');

    const noComments = compile(html, js, { comments: false, optimize: false });
    expect(noComments[0].code).not.toContain('// State');
  });

  it('produces zero JQC imports in output', () => {
    const html = `
      <div data-scope="pure">
        <span data-text="count"></span>
        <span data-show="count > 0"></span>
        <span data-class:high="count > 10"></span>
        <button data-on:click="inc">+</button>
      </div>
    `;
    const js = `
      jqc.scope('pure', ($el, $refs, initial) => {
        const count = signal(initial?.count ?? 0);
        return {
          count,
          inc: () => count.update(n => n + 1),
        };
      });
    `;

    const outputs = compile(html, js);
    const code = outputs[0].code;

    // Zero JQC runtime
    expect(code).not.toContain("from 'jqc'");
    expect(code).not.toContain('require(');
    expect(code).not.toContain('signal(');
    expect(code).not.toContain('computed(');
    expect(code).not.toContain('effect(');
    expect(code).not.toContain('.update(');
    expect(code).not.toContain('.value');

    // Should be pure jQuery
    expect(code).toContain('$(');
    expect(code).toContain('.text(');
    expect(code).toContain('.toggle(');
    expect(code).toContain('.toggleClass(');
    expect(code).toContain(".on('click'");
  });
});
