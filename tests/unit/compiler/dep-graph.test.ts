import { describe, it, expect } from 'vitest';
import { parseHTML } from '../../../packages/compiler/src/html-parser';
import { analyzeJS } from '../../../packages/compiler/src/js-analyzer';
import { buildDependencyGraph } from '../../../packages/compiler/src/dep-graph';

function buildGraph(html: string, js: string, scopeName: string) {
  const directives = parseHTML(html).get(scopeName)!;
  const analysis = analyzeJS(js).get(scopeName)!;
  return buildDependencyGraph(directives, analysis);
}

describe('Dependency Graph', () => {
  it('maps signal to DOM updates', () => {
    const html = `
      <div data-scope="test">
        <span data-text="count"></span>
        <span data-show="count > 0"></span>
      </div>
    `;
    const js = `
      jqc.scope('test', ($el) => {
        const count = signal(0);
        return { count };
      });
    `;
    const graph = buildGraph(html, js, 'test');

    const countDeps = graph.signalToDom.get('count')!;
    expect(countDeps.length).toBe(2);
    expect(countDeps.some(d => d.directive === 'text')).toBe(true);
    expect(countDeps.some(d => d.directive === 'show')).toBe(true);
  });

  it('maps computed dependencies through signals', () => {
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
    const graph = buildGraph(html, js, 'calc');

    // count → [doubled] (computed dependency)
    const countToComputed = graph.signalToComputed.get('count');
    expect(countToComputed).toContain('doubled');

    // doubled → [text update] (DOM dependency)
    const doubledDom = graph.computedToDom.get('doubled')!;
    expect(doubledDom.length).toBe(1);
    expect(doubledDom[0].directive).toBe('text');
  });

  it('tracks multi-signal expression dependencies', () => {
    const html = `
      <div data-scope="multi">
        <span data-text="first + ' ' + last"></span>
      </div>
    `;
    const js = `
      jqc.scope('multi', ($el) => {
        const first = signal('A');
        const last = signal('B');
        return { first, last };
      });
    `;
    const graph = buildGraph(html, js, 'multi');

    const firstDeps = graph.signalToDom.get('first')!;
    const lastDeps = graph.signalToDom.get('last')!;
    expect(firstDeps.length).toBe(1);
    expect(lastDeps.length).toBe(1);
    // Both should update the same DOM element
    expect(firstDeps[0].expression).toBe("first + ' ' + last");
    expect(lastDeps[0].expression).toBe("first + ' ' + last");
  });

  it('does not include event directives in signal→DOM map', () => {
    const html = `
      <div data-scope="ev">
        <button data-on:click="inc">+</button>
        <span data-text="count"></span>
      </div>
    `;
    const js = `
      jqc.scope('ev', ($el) => {
        const count = signal(0);
        return { count, inc: () => count.update(n => n + 1) };
      });
    `;
    const graph = buildGraph(html, js, 'ev');

    const countDeps = graph.signalToDom.get('count')!;
    // Only the text directive, not the event
    expect(countDeps.every(d => d.directive !== 'on')).toBe(true);
  });

  it('handles signal with no DOM dependencies', () => {
    const html = `
      <div data-scope="nodep">
        <button data-on:click="toggle">Toggle</button>
      </div>
    `;
    const js = `
      jqc.scope('nodep', ($el) => {
        const hidden = signal(false);
        return { hidden, toggle: () => { hidden.value = !hidden.value; } };
      });
    `;
    const graph = buildGraph(html, js, 'nodep');
    const hiddenDeps = graph.signalToDom.get('hidden')!;
    expect(hiddenDeps.length).toBe(0);
  });
});
