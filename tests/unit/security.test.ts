import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal } from '../../reactivity';
import { attach } from '../../directives';

function setup(html: string) {
  document.body.innerHTML = html;
}

describe('expression sandbox', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('blocks window access', () => {
    setup('<div id="t"><span data-text="typeof window"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

  it('blocks document access', () => {
    setup('<div id="t"><span data-text="typeof document"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

  it('blocks fetch access', () => {
    setup('<div id="t"><span data-text="typeof fetch"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

  it('blocks eval access', () => {
    setup('<div id="t"><span data-text="typeof eval"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

  it('blocks Function constructor access', () => {
    setup('<div id="t"><span data-text="typeof Function"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

  it('blocks XMLHttpRequest access', () => {
    setup('<div id="t"><span data-text="typeof XMLHttpRequest"></span></div>');
    attach('#t', () => ({}));
    expect($('#t span').text()).toBe('undefined');
  });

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

  it('allows scope variables', () => {
    setup('<div id="t"><span data-text="count * 2 + 1"></span></div>');
    const count = signal(5);
    attach('#t', () => ({ count }));
    expect($('#t span').text()).toBe('11');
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
