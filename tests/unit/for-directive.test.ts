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

  it('reuses DOM nodes for keyed items on update', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item.id" data-text="item.name"></span></div>');
    const items = signal([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Charlie' },
    ]);
    attach('#t', () => ({ items }));

    // Capture DOM references
    const span1 = $('#t span')[0];
    const span2 = $('#t span')[1];
    const span3 = $('#t span')[2];

    // Update items — reorder, keeping same keys
    items.value = [
      { id: 3, name: 'Charlie!' },
      { id: 1, name: 'Alice!' },
      { id: 2, name: 'Bob!' },
    ];

    // DOM nodes should be reused (same references), just reordered
    const spans = $('#t span');
    expect(spans[0]).toBe(span3); // id:3 moved to front
    expect(spans[1]).toBe(span1); // id:1 moved to middle
    expect(spans[2]).toBe(span2); // id:2 moved to end

    // Text should be updated via signals
    expect(spans.eq(0).text()).toBe('Charlie!');
    expect(spans.eq(1).text()).toBe('Alice!');
    expect(spans.eq(2).text()).toBe('Bob!');
  });

  it('appending preserves existing DOM and bindings', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item.id" data-text="item.name"></span></div>');
    const items = signal([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);
    attach('#t', () => ({ items }));

    const node1 = $('#t span')[0];
    const node2 = $('#t span')[1];

    // Append one item — existing items should keep DOM and bindings
    items.value = [
      { id: 1, name: 'Alice Updated' },
      { id: 2, name: 'Bob Updated' },
      { id: 3, name: 'Charlie' },
    ];

    expect($('#t span').length).toBe(3);
    // Same DOM nodes reused
    expect($('#t span')[0]).toBe(node1);
    expect($('#t span')[1]).toBe(node2);
    // Text updated via signal (not binding recreation)
    expect($('#t span').eq(0).text()).toBe('Alice Updated');
    expect($('#t span').eq(1).text()).toBe('Bob Updated');
    expect($('#t span').eq(2).text()).toBe('Charlie');
  });

  it('handles append efficiently (head scan skips existing)', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['a', 'b', 'c']);
    attach('#t', () => ({ items }));

    const originalNodes = Array.from($('#t span'));

    // Append
    items.value = ['a', 'b', 'c', 'd'];

    const newNodes = Array.from($('#t span'));
    expect(newNodes.length).toBe(4);
    // First 3 nodes should be the exact same DOM elements
    expect(newNodes[0]).toBe(originalNodes[0]);
    expect(newNodes[1]).toBe(originalNodes[1]);
    expect(newNodes[2]).toBe(originalNodes[2]);
    expect(newNodes[3]).not.toBe(originalNodes[0]); // new node
    expect($('#t span').eq(3).text()).toBe('d');
  });

  it('handles prepend correctly', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['b', 'c']);
    attach('#t', () => ({ items }));

    const nodeBefore = $('#t span')[0];

    items.value = ['a', 'b', 'c'];

    expect($('#t span').length).toBe(3);
    expect($('#t span').eq(0).text()).toBe('a');
    expect($('#t span').eq(1).text()).toBe('b');
    expect($('#t span').eq(2).text()).toBe('c');
    // 'b' node should be reused
    expect($('#t span')[1]).toBe(nodeBefore);
  });

  it('handles removal correctly', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['a', 'b', 'c', 'd']);
    attach('#t', () => ({ items }));

    const nodeA = $('#t span')[0];
    const nodeD = $('#t span')[3];

    // Remove middle items
    items.value = ['a', 'd'];

    expect($('#t span').length).toBe(2);
    expect($('#t span')[0]).toBe(nodeA);
    expect($('#t span')[1]).toBe(nodeD);
    expect($('#t span').eq(0).text()).toBe('a');
    expect($('#t span').eq(1).text()).toBe('d');
  });

  it('handles empty list', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['a', 'b']);
    attach('#t', () => ({ items }));
    expect($('#t span').length).toBe(2);

    items.value = [];
    expect($('#t span').length).toBe(0);

    // Re-populate
    items.value = ['x', 'y'];
    expect($('#t span').length).toBe(2);
    expect($('#t span').eq(0).text()).toBe('x');
    expect($('#t span').eq(1).text()).toBe('y');
  });

  it('handles full replacement (no matching keys)', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item" data-text="item"></span></div>');
    const items = signal(['a', 'b', 'c']);
    attach('#t', () => ({ items }));

    const oldNodes = Array.from($('#t span'));

    items.value = ['x', 'y', 'z'];

    const newNodes = Array.from($('#t span'));
    expect(newNodes.length).toBe(3);
    // All nodes should be different (no key matches)
    expect(newNodes[0]).not.toBe(oldNodes[0]);
    expect(newNodes[1]).not.toBe(oldNodes[1]);
    expect(newNodes[2]).not.toBe(oldNodes[2]);
    expect($('#t span').eq(0).text()).toBe('x');
    expect($('#t span').eq(1).text()).toBe('y');
    expect($('#t span').eq(2).text()).toBe('z');
  });

  it('updates item data in-place via signals', () => {
    setup('<div id="t"><span data-for="item in items" data-key="item.id" data-text="item.name"></span></div>');
    const items = signal([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);
    attach('#t', () => ({ items }));

    const node1 = $('#t span')[0];

    // Update name without changing key
    items.value = [
      { id: 1, name: 'ALICE' },
      { id: 2, name: 'BOB' },
    ];

    // Same DOM nodes, updated text
    expect($('#t span')[0]).toBe(node1);
    expect($('#t span').eq(0).text()).toBe('ALICE');
    expect($('#t span').eq(1).text()).toBe('BOB');
  });

  it('index variable updates correctly on reorder', () => {
    setup('<div id="t"><span data-for="(item, idx) in items" data-key="item" data-text="`${idx}:${item}`"></span></div>');
    const items = signal(['a', 'b', 'c']);
    attach('#t', () => ({ items }));

    expect($('#t span').eq(0).text()).toBe('0:a');
    expect($('#t span').eq(1).text()).toBe('1:b');
    expect($('#t span').eq(2).text()).toBe('2:c');

    // Reverse
    items.value = ['c', 'b', 'a'];

    expect($('#t span').eq(0).text()).toBe('0:c');
    expect($('#t span').eq(1).text()).toBe('1:b');
    expect($('#t span').eq(2).text()).toBe('2:a');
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
