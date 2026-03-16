import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal } from '../../reactivity';
import { attach } from '../../directives';

function setup(html: string) {
  document.body.innerHTML = html;
}

describe('Layer 1: AST validation', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('blocks constructor access (static)', () => {
    setup('<div id="t"><span data-text="count.constructor"></span></div>');
    attach('#t', () => ({ count: signal(0) }));
    expect($('#t span').text()).toBe('');
  });

  it('blocks constructor chain escape', () => {
    setup(`<div id="t"><span data-text="''.constructor.constructor('return this')()"></span></div>`);
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks __proto__ access', () => {
    setup('<div id="t"><span data-text="({}).__proto__"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks prototype access', () => {
    setup('<div id="t"><span data-text="Object.prototype"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks computed property access (string concat bypass)', () => {
    // This is the attack regex can never catch: obj['const'+'ructor']
    setup(`<div id="t"><span data-text="''['const' + 'ructor']"></span></div>`);
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks computed property access (variable key)', () => {
    setup('<div id="t"><span data-text="obj[key]"></span></div>');
    attach('#t', () => ({ obj: signal({ a: 1 }), key: signal('a') }));
    expect($('#t span').text()).toBe('');
  });

  it('allows numeric index access on arrays', () => {
    setup('<div id="t"><span data-text="items[0]"></span></div>');
    attach('#t', () => ({ items: signal(['hello', 'world']) }));
    expect($('#t span').text()).toBe('hello');
  });

  it('blocks import()', () => {
    setup(`<div id="t"><button data-on:click="import('/evil.js')">x</button></div>`);
    attach('#t', () => ({}));
    $('#t button').trigger('click');
    // No error, just silently blocked
  });

  it('blocks eval()', () => {
    setup(`<div id="t"><span data-text="eval('1+1')"></span></div>`);
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks Function()', () => {
    setup(`<div id="t"><span data-text="Function('return 1')()"></span></div>`);
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks arrow function creation', () => {
    setup('<div id="t"><span data-text="(() => 1)()"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks function expression creation', () => {
    setup('<div id="t"><span data-text="(function(){ return 1 })()"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks new expressions', () => {
    setup('<div id="t"><span data-text="new Date()"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks async function creation', () => {
    setup('<div id="t"><span data-text="(async () => 1)()"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks globalThis', () => {
    setup('<div id="t"><span data-text="globalThis"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks require', () => {
    setup(`<div id="t"><span data-text="require('fs')"></span></div>`);
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks window', () => {
    setup('<div id="t"><span data-text="window"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks document', () => {
    setup('<div id="t"><span data-text="document"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });

  it('blocks Proxy/Reflect (meta-programming)', () => {
    setup('<div id="t"><span data-text="typeof Proxy"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('');
  });
});

describe('Layer 2: proxy defense', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('blocks dangerous props on scope values', () => {
    setup('<div id="t"><span data-text="user.constructor"></span></div>');
    attach('#t', () => ({ user: signal({ name: 'test' }) }));
    // Caught by Layer 1 (AST) AND Layer 2 (proxy) AND resolve()
    expect($('#t span').text()).toBe('');
  });

  it('blocks fetch via AST (dangerous global)', () => {
    setup('<div id="t"><span data-text="typeof fetch"></span></div>');
    attach('#t', () => ({}));
    // Layer 1 blocks 'fetch' identifier entirely → expression returns undefined → empty text
    expect($('#t span').text()).toBe('');
  });

  it('event handler cannot access globals', () => {
    const spy = vi.fn();
    (globalThis as any).__spy = spy;
    setup('<div id="t"><button data-on:click="__spy && __spy()">x</button></div>');
    attach('#t', () => ({}));
    $('#t button').trigger('click');
    expect(spy).not.toHaveBeenCalled();
    delete (globalThis as any).__spy;
  });
});

describe('Layer 3: return value wrapping', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('allows safe object property access', () => {
    setup('<div id="t"><span data-text="user.name"></span></div>');
    attach('#t', () => ({ user: signal({ name: 'Alice' }) }));
    expect($('#t span').text()).toBe('Alice');
  });

  it('allows array length', () => {
    setup('<div id="t"><span data-text="items.length"></span></div>');
    attach('#t', () => ({ items: signal([1, 2, 3]) }));
    expect($('#t span').text()).toBe('3');
  });
});

describe('safe operations still work', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('allows Math', () => {
    setup('<div id="t"><span data-text="Math.max(1, 5, 3)"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('5');
  });

  it('allows JSON', () => {
    setup('<div id="t"><span data-text="JSON.stringify({a:1})"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('{"a":1}');
  });

  it('allows Number/String/Boolean', () => {
    setup('<div id="t"><span data-text="Number(\'42\')"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('42');
  });

  it('allows arithmetic and comparison', () => {
    setup('<div id="t"><span data-text="count * 2 + 1"></span></div>');
    attach('#t', () => ({ count: signal(5) }));
    expect($('#t span').text()).toBe('11');
  });

  it('allows ternary', () => {
    setup('<div id="t"><span data-text="count > 0 ? \'pos\' : \'neg\'"></span></div>');
    attach('#t', () => ({ count: signal(5) }));
    expect($('#t span').text()).toBe('pos');
  });

  it('allows string methods', () => {
    setup('<div id="t"><span data-text="name.toUpperCase()"></span></div>');
    attach('#t', () => ({ name: signal('hello') }));
    expect($('#t span').text()).toBe('HELLO');
  });

  it('allows method calls', () => {
    setup('<div id="t"><button data-on:click="inc()">+</button><span data-text="count"></span></div>');
    const count = signal(0);
    attach('#t', () => ({ count, inc: () => count.update(n => n + 1) }));
    $('#t button').trigger('click');
    expect($('#t span').text()).toBe('1');
  });

  it('allows increment/decrement statements', () => {
    setup('<div id="t"><button data-on:click="count++">+</button><span data-text="count"></span></div>');
    attach('#t', () => ({ count: signal(0) }));
    $('#t button').trigger('click');
    expect($('#t span').text()).toBe('1');
  });

  it('allows assignment statements', () => {
    setup('<div id="t"><button data-on:click="count = count + 10">+10</button><span data-text="count"></span></div>');
    attach('#t', () => ({ count: signal(0) }));
    $('#t button').trigger('click');
    expect($('#t span').text()).toBe('10');
  });

  it('allows template literals', () => {
    setup('<div id="t"><span data-text="`Hello ${name}`"></span></div>');
    attach('#t', () => ({ name: signal('World') }));
    expect($('#t span').text()).toBe('Hello World');
  });
});
