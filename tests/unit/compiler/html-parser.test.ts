import { describe, it, expect } from 'vitest';
import { parseHTML } from '../../../packages/compiler/src/html-parser';

describe('HTML Parser', () => {
  it('extracts directive tree from a simple scope', () => {
    const html = `
      <div data-scope="counter">
        <span data-text="count"></span>
        <button data-on:click="inc">+</button>
      </div>
    `;
    const trees = parseHTML(html);
    expect(trees.has('counter')).toBe(true);

    const tree = trees.get('counter')!;
    expect(tree.scopeName).toBe('counter');
    expect(tree.rootSelector).toBe('[data-scope="counter"]');
    expect(tree.elements.length).toBeGreaterThanOrEqual(2);

    // Find the text directive
    const textEl = tree.elements.find(e => e.directives.some(d => d.name === 'text'));
    expect(textEl).toBeDefined();
    expect(textEl!.directives[0].expression).toBe('count');

    // Find the click directive
    const clickEl = tree.elements.find(e => e.directives.some(d => d.name === 'on'));
    expect(clickEl).toBeDefined();
    expect(clickEl!.directives[0].arg).toBe('click');
    expect(clickEl!.directives[0].expression).toBe('inc');
  });

  it('collects data-class directives with arg', () => {
    const html = `
      <div data-scope="test">
        <span data-class:active="isActive"></span>
        <span data-class:highlight="isHighlighted"></span>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('test')!;
    const classEls = tree.elements.filter(e => e.directives.some(d => d.name === 'class'));
    expect(classEls.length).toBe(2);
    expect(classEls[0].directives[0].arg).toBe('active');
    expect(classEls[1].directives[0].arg).toBe('highlight');
  });

  it('collects data-show, data-hide directives', () => {
    const html = `
      <div data-scope="visibility">
        <span data-show="visible">shown</span>
        <span data-hide="hidden">hidden</span>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('visibility')!;
    const showEl = tree.elements.find(e => e.directives.some(d => d.name === 'show'));
    const hideEl = tree.elements.find(e => e.directives.some(d => d.name === 'hide'));
    expect(showEl!.directives[0].expression).toBe('visible');
    expect(hideEl!.directives[0].expression).toBe('hidden');
  });

  it('handles data-on with modifiers', () => {
    const html = `
      <div data-scope="events">
        <button data-on:click.prevent.stop="submit">Go</button>
        <input data-on:keydown.enter="search" />
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('events')!;
    const btnEl = tree.elements.find(e => e.tag === 'button');
    expect(btnEl!.directives[0].arg).toBe('click.prevent.stop');
    const inputEl = tree.elements.find(e => e.tag === 'input');
    expect(inputEl!.directives[0].arg).toBe('keydown.enter');
  });

  it('collects data-attr, data-prop, data-css directives', () => {
    const html = `
      <div data-scope="attrs">
        <a data-attr:href="url">link</a>
        <input data-prop:disabled="isDisabled" />
        <div data-css:color="textColor"></div>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('attrs')!;

    const attrEl = tree.elements.find(e => e.directives.some(d => d.name === 'attr'));
    expect(attrEl!.directives[0].arg).toBe('href');

    const propEl = tree.elements.find(e => e.directives.some(d => d.name === 'prop'));
    expect(propEl!.directives[0].arg).toBe('disabled');

    const cssEl = tree.elements.find(e => e.directives.some(d => d.name === 'css'));
    expect(cssEl!.directives[0].arg).toBe('color');
  });

  it('collects data-val with modifiers', () => {
    const html = `
      <div data-scope="form">
        <input data-val.lazy.trim="search" />
        <input data-val.debounce.300.number="amount" />
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('form')!;

    const els = tree.elements.filter(e => e.directives.some(d => d.name === 'val'));
    expect(els.length).toBe(2);
    expect(els[0].directives[0].arg).toBe('lazy.trim');
    expect(els[1].directives[0].arg).toBe('debounce.300.number');
  });

  it('parses data-for expression', () => {
    const html = `
      <div data-scope="list">
        <template data-for="item in items" data-key="item.id">
          <span data-text="item.name"></span>
        </template>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('list')!;

    const forEl = tree.elements.find(e => e.forInfo);
    expect(forEl).toBeDefined();
    expect(forEl!.forInfo!.itemVar).toBe('item');
    expect(forEl!.forInfo!.iterableExpr).toBe('items');
    expect(forEl!.keyExpr).toBe('item.id');
  });

  it('parses data-for with index variable', () => {
    const html = `
      <div data-scope="indexed">
        <template data-for="(item, idx) in items">
          <span data-text="idx"></span>
        </template>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('indexed')!;
    const forEl = tree.elements.find(e => e.forInfo);
    expect(forEl!.forInfo!.itemVar).toBe('item');
    expect(forEl!.forInfo!.indexVar).toBe('idx');
  });

  it('stops at nested scope boundaries', () => {
    const html = `
      <div data-scope="parent">
        <span data-text="parentVal"></span>
        <div data-scope="child">
          <span data-text="childVal"></span>
        </div>
      </div>
    `;
    const trees = parseHTML(html);

    const parent = trees.get('parent')!;
    const parentExprs = [...parent.expressions];
    expect(parentExprs).toContain('parentVal');
    expect(parentExprs).not.toContain('childVal');

    const child = trees.get('child')!;
    const childExprs = [...child.expressions];
    expect(childExprs).toContain('childVal');
  });

  it('skips inline scope expressions (Tier 1)', () => {
    const html = `
      <div data-scope="{ count: signal(0) }">
        <span data-text="count"></span>
      </div>
    `;
    const trees = parseHTML(html);
    // Should skip inline expressions
    expect(trees.size).toBe(0);
  });

  it('collects expressions into the set', () => {
    const html = `
      <div data-scope="exprs">
        <span data-text="count"></span>
        <span data-show="count > 0"></span>
        <span data-class:high="count > 10"></span>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('exprs')!;
    expect(tree.expressions.has('count')).toBe(true);
    expect(tree.expressions.has('count > 0')).toBe(true);
    expect(tree.expressions.has('count > 10')).toBe(true);
  });

  it('collects data-ref elements', () => {
    const html = `
      <div data-scope="refs">
        <span data-ref="label" data-text="msg"></span>
      </div>
    `;
    const trees = parseHTML(html);
    const tree = trees.get('refs')!;
    const refEl = tree.elements.find(e => e.ref === 'label');
    expect(refEl).toBeDefined();
  });
});
