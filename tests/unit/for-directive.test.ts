import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal, computed } from '../../src/reactivity';
import { attach, boot, jqc } from '../../src/directives';
import { html as htmlTag } from '../../src/template';

function setup(html: string) {
  document.body.innerHTML = html;
}

describe('element-level data-for', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('clones element for each item', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['a', 'b', 'c']);
    attach('#t', () => ({ items }));
    const spans = $('#t span');
    expect(spans.length).toBe(3);
    expect(spans.eq(0).text()).toBe('a');
    expect(spans.eq(1).text()).toBe('b');
    expect(spans.eq(2).text()).toBe('c');
  });

  it('data-class on clone reacts to scope signal changes', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item" data-class:active="active === item"></span></div>');
    const items = signal(['x', 'y', 'z']);
    const active = signal('y');
    attach('#t', () => ({ items, active }));

    // y should have active class
    expect($('#t span').eq(0).hasClass('active')).toBe(false);
    expect($('#t span').eq(1).hasClass('active')).toBe(true);
    expect($('#t span').eq(2).hasClass('active')).toBe(false);

    // Change active signal
    active.value = 'z';
    expect($('#t span').eq(0).hasClass('active')).toBe(false);
    expect($('#t span').eq(1).hasClass('active')).toBe(false);
    expect($('#t span').eq(2).hasClass('active')).toBe(true);
  });

  it('data-on:click on clone calls scope method', () => {
    setup('<div id="t"><button data-for="item in items" data-key="item" data-text="item" data-on:click="select(item)"></button></div>');
    const items = signal(['a', 'b']);
    const selected = signal('');
    const select = (v: string) => { selected.value = v; };
    attach('#t', () => ({ items, selected, select }));

    $('#t button').eq(1).trigger('click');
    expect(selected.value).toBe('b');
  });

  it('data-on:click with ternary expression works', () => {
    setup('<div id="t"><span data-for="col in cols" data-key="col.key" data-text="col.label" data-on:click="col.sortable ? setSort(col.key) : null"></span></div>');
    const cols = signal([
      { key: 'id', label: 'ID', sortable: true },
      { key: 'name', label: 'Name', sortable: true },
    ]);
    const sortKey = signal<string | null>(null);
    const setSort = (k: string) => { sortKey.value = k; };
    attach('#t', () => ({ cols, sortKey, setSort }));

    $('#t span').eq(0).trigger('click');
    expect(sortKey.value).toBe('id');

    $('#t span').eq(1).trigger('click');
    expect(sortKey.value).toBe('name');
  });

  it('works inside auto-rendered scope template', () => {
    jqc.scope('test-for-table', () => {
      const cols = signal([
        { key: 'id', label: 'ID', sortable: true },
        { key: 'name', label: 'Name', sortable: true },
      ]);
      const sortKey = signal<string | null>(null);
      function setSort(k: string) { sortKey.value = k; }
      return { cols, sortKey, setSort };
    });

    jqc.template('test-for-table', htmlTag`
      <table>
        <thead>
          <tr>
            <th data-for="col in cols" data-key="col.key"
                data-text="col.label"
                data-class:active="sortKey === col.key"
                data-on:click="setSort(col.key)"></th>
          </tr>
        </thead>
      </table>
    `);

    setup('<div data-scope="test-for-table" data-cloak></div>');
    boot();

    const ths = $('th');
    expect(ths.length).toBe(2);
    expect(ths.eq(0).text()).toBe('ID');
    expect(ths.eq(1).text()).toBe('Name');

    // Click should call setSort
    ths.eq(0).trigger('click');
    expect(ths.eq(0).hasClass('active')).toBe(true);
    expect(ths.eq(1).hasClass('active')).toBe(false);
  });
});
