import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal, computed, effect } from '../../src/reactivity';
import { attach, boot, register, jqc, registry } from '../../src/directives';

function setup(html: string) {
  document.body.innerHTML = html;
  return $(document.body.children[0]!);
}

describe('attach + directives', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('data-text binds text content', () => {
    setup('<div id="t"><span data-text="msg"></span></div>');
    const msg = signal('hello');
    attach('#t', () => ({ msg }));
    expect($('#t span').text()).toBe('hello');
    msg.value = 'world';
    expect($('#t span').text()).toBe('world');
  });

  it('data-show toggles visibility', () => {
    setup('<div id="t"><span data-show="visible">hi</span></div>');
    const visible = signal(false);
    attach('#t', () => ({ visible }));
    expect($('#t span').css('display')).toBe('none');
    visible.value = true;
    expect($('#t span').css('display')).not.toBe('none');
  });

  it('data-hide is inverse of show', () => {
    setup('<div id="t"><span data-hide="hidden">hi</span></div>');
    const hidden = signal(true);
    attach('#t', () => ({ hidden }));
    expect($('#t span').css('display')).toBe('none');
  });

  it('data-class toggles a class', () => {
    setup('<div id="t"><span data-class:active="on"></span></div>');
    const on = signal(false);
    attach('#t', () => ({ on }));
    expect($('#t span').hasClass('active')).toBe(false);
    on.value = true;
    expect($('#t span').hasClass('active')).toBe(true);
  });

  it('data-attr sets/removes attribute', () => {
    setup('<div id="t"><a data-attr:href="url">link</a></div>');
    const url = signal<string | null>('https://example.com');
    attach('#t', () => ({ url }));
    expect($('#t a').attr('href')).toBe('https://example.com');
    url.value = null;
    expect($('#t a').attr('href')).toBeUndefined();
  });

  it('data-on:click fires handler', () => {
    setup('<div id="t"><button data-on:click="inc">+</button><span data-text="count"></span></div>');
    const count = signal(0);
    attach('#t', () => ({
      count,
      inc: () => count.update(n => n + 1),
    }));
    expect($('#t span').text()).toBe('0');
    $('#t button').trigger('click');
    expect($('#t span').text()).toBe('1');
  });

  it('data-on:click with expression', () => {
    setup('<div id="t"><button data-on:click="count++">+</button><span data-text="count"></span></div>');
    const count = signal(0);
    attach('#t', () => ({ count }));
    $('#t button').trigger('click');
    $('#t button').trigger('click');
    expect($('#t span').text()).toBe('2');
  });

  it('data-ref collects refs', () => {
    setup('<div id="t"><span data-ref="label">hi</span></div>');
    const inst = attach('#t', () => ({}));
    expect(inst.$refs.label.text()).toBe('hi');
  });

  it('data-val two-way binding', () => {
    setup('<div id="t"><input data-val="name" type="text" /></div>');
    const name = signal('');
    attach('#t', () => ({ name }));
    // Signal → DOM
    name.value = 'Alice';
    expect($('#t input').val()).toBe('Alice');
    // DOM → Signal
    $('#t input').val('Bob').trigger('input');
    expect(name.value).toBe('Bob');
  });

  it('data-ignore skips subtree', () => {
    setup('<div id="t"><div data-ignore><span data-text="secret"></span></div><span data-text="visible"></span></div>');
    const secret = signal('hidden');
    const visible = signal('shown');
    attach('#t', () => ({ secret, visible }));
    expect($('#t [data-ignore] span').text()).toBe(''); // not processed
    expect($('#t > span').text()).toBe('shown');
  });

  it('data-cloak is removed after attach', () => {
    setup('<div id="t" data-cloak></div>');
    expect($('#t').attr('data-cloak')).toBeDefined();
    attach('#t', () => ({}));
    expect($('#t').attr('data-cloak')).toBeUndefined();
  });

  it('destroy() cleans up effects', () => {
    setup('<div id="t"><span data-text="v"></span></div>');
    const v = signal('a');
    const inst = attach('#t', () => ({ v }));
    expect($('#t span').text()).toBe('a');
    inst.destroy();
    v.value = 'b';
    expect($('#t span').text()).toBe('a'); // not updated
  });
});

describe('expression evaluation', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('evaluates ternary expressions', () => {
    setup('<div id="t"><span data-text="count > 0 ? \'positive\' : \'non-positive\'"></span></div>');
    const count = signal(5);
    attach('#t', () => ({ count }));
    expect($('#t span').text()).toBe('positive');
    count.value = -1;
    expect($('#t span').text()).toBe('non-positive');
  });

  it('evaluates comparison in data-show', () => {
    setup('<div id="t"><span data-show="count >= 10">big</span></div>');
    const count = signal(5);
    attach('#t', () => ({ count }));
    expect($('#t span').css('display')).toBe('none');
    count.value = 10;
    expect($('#t span').css('display')).not.toBe('none');
  });
});

describe('boot + register', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('auto-discovers and mounts [data-jqc]', () => {
    setup('<div data-jqc="demo"><span data-text="x"></span></div>');
    register('demo', () => ({ x: signal(42) }));
    boot();
    expect($('[data-jqc] span').text()).toBe('42');
  });
});

describe('data-scope (Tier 1 & 2)', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('inline scope auto-wraps in signals', () => {
    setup('<div data-scope="{ count: 0 }"><span data-text="count"></span><button data-on:click="count++">+</button></div>');
    boot();
    expect($('span').text()).toBe('0');
    $('button').trigger('click');
    expect($('span').text()).toBe('1');
  });

  it('named scope via jqc.scope()', () => {
    jqc.scope('test-named', () => ({
      greeting: signal('hi'),
    }));
    setup('<div data-scope="test-named"><span data-text="greeting"></span></div>');
    boot();
    expect($('span').text()).toBe('hi');
  });

  it('passes data-* attrs to scope factory', () => {
    let received: any;
    jqc.scope('test-attrs', (_$el, _$refs, initial) => {
      received = initial;
      return { v: signal(initial?.count ?? 0) };
    });
    setup('<div data-scope="test-attrs" data-count="42" data-name="test"><span data-text="v"></span></div>');
    boot();
    expect(received.count).toBe(42);
    expect(received.name).toBe('test');
    expect($('span').text()).toBe('42');
  });
});
