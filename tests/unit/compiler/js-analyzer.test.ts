import { describe, it, expect } from 'vitest';
import { analyzeJS, stripSignalAccessors } from '../../../packages/compiler/src/js-analyzer';

describe('JS Analyzer', () => {
  it('finds jqc.scope() calls', () => {
    const source = `
      jqc.scope('counter', ($el, $refs, initial) => {
        const count = signal(0);
        return { count, inc: () => count.update(n => n + 1) };
      });
    `;
    const analyses = analyzeJS(source);
    expect(analyses.has('counter')).toBe(true);
  });

  it('identifies signal declarations', () => {
    const source = `
      jqc.scope('counter', ($el, $refs, initial) => {
        const count = signal(0);
        const name = signal('hello');
        return { count, name };
      });
    `;
    const analysis = analyzeJS(source).get('counter')!;
    expect(analysis.signals.length).toBe(2);
    expect(analysis.signals[0].name).toBe('count');
    expect(analysis.signals[0].initialValue).toBe('0');
    expect(analysis.signals[1].name).toBe('name');
    expect(analysis.signals[1].initialValue).toBe("'hello'");
  });

  it('identifies computed declarations', () => {
    const source = `
      jqc.scope('test', ($el) => {
        const count = signal(0);
        const doubled = computed(() => count.value * 2);
        return { count, doubled };
      });
    `;
    const analysis = analyzeJS(source).get('test')!;
    expect(analysis.computeds.length).toBe(1);
    expect(analysis.computeds[0].name).toBe('doubled');
    expect(analysis.computeds[0].dependencies).toContain('count');
    // Body should have .value stripped
    expect(analysis.computeds[0].bodyExpr).toBe('count * 2');
  });

  it('identifies methods and their signal writes', () => {
    const source = `
      jqc.scope('counter', ($el) => {
        const count = signal(0);
        return {
          count,
          inc: () => count.update(n => n + 1),
          reset: () => { count.value = 0; },
        };
      });
    `;
    const analysis = analyzeJS(source).get('counter')!;
    expect(analysis.methods.length).toBe(2);

    const inc = analysis.methods.find(m => m.name === 'inc')!;
    expect(inc.writes).toContain('count');

    const reset = analysis.methods.find(m => m.name === 'reset')!;
    expect(reset.writes).toContain('count');
  });

  it('identifies static values', () => {
    const source = `
      jqc.scope('test', ($el) => {
        const count = signal(0);
        return { count, label: "Counter" };
      });
    `;
    const analysis = analyzeJS(source).get('test')!;
    expect(analysis.statics.length).toBe(1);
    expect(analysis.statics[0].name).toBe('label');
    expect(analysis.statics[0].value).toBe('"Counter"');
  });

  it('tracks write sites per method', () => {
    const source = `
      jqc.scope('multi', ($el) => {
        const a = signal(0);
        const b = signal('');
        return {
          a, b,
          updateBoth: () => { a.value = 1; b.value = 'x'; },
        };
      });
    `;
    const analysis = analyzeJS(source).get('multi')!;
    const method = analysis.methods.find(m => m.name === 'updateBoth')!;
    expect(method.writes).toContain('a');
    expect(method.writes).toContain('b');

    // Write sites should include both
    const writeSites = analysis.writeSites.filter(w => w.methodName === 'updateBoth');
    expect(writeSites.length).toBe(2);
  });

  it('detects signal.update() writes', () => {
    const source = `
      jqc.scope('test', ($el) => {
        const items = signal([]);
        return {
          items,
          add: () => items.update(list => [...list, 'new']),
        };
      });
    `;
    const analysis = analyzeJS(source).get('test')!;
    const add = analysis.methods.find(m => m.name === 'add')!;
    expect(add.writes).toContain('items');
  });

  it('detects increment/decrement writes on .value', () => {
    const source = `
      jqc.scope('test', ($el) => {
        const count = signal(0);
        return {
          count,
          inc: () => { count.value++; },
          dec: () => { count.value--; },
        };
      });
    `;
    const analysis = analyzeJS(source).get('test')!;
    const inc = analysis.methods.find(m => m.name === 'inc')!;
    expect(inc.writes).toContain('count');
    const dec = analysis.methods.find(m => m.name === 'dec')!;
    expect(dec.writes).toContain('count');
  });

  it('handles computed with block body', () => {
    const source = `
      jqc.scope('test', ($el) => {
        const count = signal(0);
        const label = computed(() => {
          return count.value > 0 ? 'positive' : 'zero';
        });
        return { count, label };
      });
    `;
    const analysis = analyzeJS(source).get('test')!;
    expect(analysis.computeds.length).toBe(1);
    expect(analysis.computeds[0].dependencies).toContain('count');
  });

  it('handles initial?.xxx ?? default pattern', () => {
    const source = `
      jqc.scope('counter', ($el, $refs, initial) => {
        const count = signal(initial?.count ?? 0);
        return { count };
      });
    `;
    const analysis = analyzeJS(source).get('counter')!;
    expect(analysis.signals[0].initialValue).toBe('initial?.count ?? 0');
  });

  it('handles multiple scope registrations', () => {
    const source = `
      jqc.scope('a', ($el) => {
        const x = signal(1);
        return { x };
      });
      jqc.scope('b', ($el) => {
        const y = signal(2);
        return { y };
      });
    `;
    const analyses = analyzeJS(source);
    expect(analyses.has('a')).toBe(true);
    expect(analyses.has('b')).toBe(true);
    expect(analyses.get('a')!.signals[0].name).toBe('x');
    expect(analyses.get('b')!.signals[0].name).toBe('y');
  });
});

describe('stripSignalAccessors', () => {
  it('strips .value', () => {
    expect(stripSignalAccessors('count.value * 2')).toBe('count * 2');
  });

  it('strips .peek()', () => {
    expect(stripSignalAccessors('count.peek() + 1')).toBe('count + 1');
  });

  it('strips both', () => {
    expect(stripSignalAccessors('a.value + b.peek()')).toBe('a + b');
  });
});
