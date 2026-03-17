import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal } from '../../src/reactivity';
import { jqc, boot, registry, ScopeContext, _scopeInstances } from '../../src/directives';

function setup(html: string) {
  document.body.innerHTML = html;
  return $(document.body.children[0]!);
}

describe('ScopeContext', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    // Clear any registered scopes between tests
    registry.destroyAll();
  });

  describe('onMount / onDestroy lifecycle', () => {
    it('fires onMount after directive processing', () => {
      const mountSpy = vi.fn();
      jqc.scope('mount-test', ($el, $refs, initial, ctx) => {
        ctx!.onMount(mountSpy);
        return { count: signal(0) };
      });
      setup('<div data-scope="mount-test"></div>');
      const instances = boot();
      expect(mountSpy).toHaveBeenCalledOnce();
      instances.forEach(i => i.destroy());
    });

    it('fires onDestroy when destroy() is called', () => {
      const destroySpy = vi.fn();
      jqc.scope('destroy-test', ($el, $refs, initial, ctx) => {
        ctx!.onDestroy(destroySpy);
        return { count: signal(0) };
      });
      setup('<div data-scope="destroy-test"></div>');
      const instances = boot();
      expect(destroySpy).not.toHaveBeenCalled();
      instances[0].destroy();
      expect(destroySpy).toHaveBeenCalledOnce();
    });

    it('onMount return value serves as cleanup on destroy', () => {
      const cleanupSpy = vi.fn();
      jqc.scope('mount-cleanup', ($el, $refs, initial, ctx) => {
        ctx!.onMount(() => {
          return cleanupSpy;
        });
        return {};
      });
      setup('<div data-scope="mount-cleanup"></div>');
      const instances = boot();
      expect(cleanupSpy).not.toHaveBeenCalled();
      instances[0].destroy();
      expect(cleanupSpy).toHaveBeenCalledOnce();
    });

    it('supports multiple onMount and onDestroy callbacks', () => {
      const order: string[] = [];
      jqc.scope('multi-lifecycle', ($el, $refs, initial, ctx) => {
        ctx!.onMount(() => { order.push('mount1'); });
        ctx!.onMount(() => { order.push('mount2'); });
        ctx!.onDestroy(() => { order.push('destroy1'); });
        ctx!.onDestroy(() => { order.push('destroy2'); });
        return {};
      });
      setup('<div data-scope="multi-lifecycle"></div>');
      const instances = boot();
      expect(order).toEqual(['mount1', 'mount2']);
      instances[0].destroy();
      expect(order).toEqual(['mount1', 'mount2', 'destroy1', 'destroy2']);
    });
  });

  describe('provide / inject', () => {
    it('child scope injects value provided by parent', () => {
      let injectedValue: any;

      jqc.scope('provider', ($el, $refs, initial, ctx) => {
        ctx!.provide('theme', 'dark');
        return {};
      });

      jqc.scope('consumer', ($el, $refs, initial, ctx) => {
        injectedValue = ctx!.inject('theme');
        return {};
      });

      setup(`
        <div data-scope="provider">
          <div data-scope="consumer"></div>
        </div>
      `);
      boot();
      expect(injectedValue).toBe('dark');
    });

    it('inject returns fallback when no provider exists', () => {
      let injectedValue: any;

      jqc.scope('no-provider', ($el, $refs, initial, ctx) => {
        injectedValue = ctx!.inject('missing', 'fallback-value');
        return {};
      });

      setup('<div data-scope="no-provider"></div>');
      boot();
      expect(injectedValue).toBe('fallback-value');
    });

    it('inject finds the nearest ancestor provider', () => {
      let injectedValue: any;

      jqc.scope('outer-provider', ($el, $refs, initial, ctx) => {
        ctx!.provide('level', 'outer');
        return {};
      });

      jqc.scope('inner-provider', ($el, $refs, initial, ctx) => {
        ctx!.provide('level', 'inner');
        return {};
      });

      jqc.scope('level-consumer', ($el, $refs, initial, ctx) => {
        injectedValue = ctx!.inject('level');
        return {};
      });

      setup(`
        <div data-scope="outer-provider">
          <div data-scope="inner-provider">
            <div data-scope="level-consumer"></div>
          </div>
        </div>
      `);
      boot();
      expect(injectedValue).toBe('inner');
    });

    it('provide works with signal values', () => {
      const themeSignal = signal('light');
      let injected: any;

      jqc.scope('sig-provider', ($el, $refs, initial, ctx) => {
        ctx!.provide('theme', themeSignal);
        return {};
      });

      jqc.scope('sig-consumer', ($el, $refs, initial, ctx) => {
        injected = ctx!.inject('theme');
        return {};
      });

      setup(`
        <div data-scope="sig-provider">
          <div data-scope="sig-consumer"></div>
        </div>
      `);
      boot();
      expect(injected).toBe(themeSignal);
      expect(injected.value).toBe('light');
    });
  });

  describe('$dispatch', () => {
    it('dispatches CustomEvent that bubbles to parent', () => {
      const handler = vi.fn();

      jqc.scope('dispatch-parent', ($el, $refs) => {
        return { handleSave: handler };
      });

      jqc.scope('dispatch-child', ($el, $refs, initial, ctx) => {
        return {
          save() { ctx!.$dispatch('save', { id: 42 }); },
        };
      });

      setup(`
        <div data-scope="dispatch-parent" data-on:save="handleSave($event)">
          <div data-scope="dispatch-child">
            <button data-on:click="save">Save</button>
          </div>
        </div>
      `);
      boot();

      // Trigger save via the child scope
      $('[data-scope="dispatch-child"] button').trigger('click');
      expect(handler).toHaveBeenCalledOnce();
    });

    it('$dispatch is available as a scope function in HTML expressions', () => {
      const handler = vi.fn();

      jqc.scope('html-dispatch-parent', ($el, $refs) => {
        return { onSave: handler };
      });

      jqc.scope('html-dispatch-child', () => {
        return {};
      });

      setup(`
        <div data-scope="html-dispatch-parent" data-on:child-save="onSave($event)">
          <div data-scope="html-dispatch-child">
            <button data-on:click="$dispatch('child-save', { id: 1 })">Save</button>
          </div>
        </div>
      `);
      boot();

      $('[data-scope="html-dispatch-child"] button').trigger('click');
      expect(handler).toHaveBeenCalledOnce();
    });

    it('$dispatch includes detail data', () => {
      let receivedDetail: any;

      jqc.scope('detail-parent', ($el) => {
        $el.on('item-update', (e: any) => {
          receivedDetail = e.originalEvent.detail;
        });
        return {};
      });

      jqc.scope('detail-child', ($el, $refs, initial, ctx) => {
        return {
          update() { ctx!.$dispatch('item-update', { id: 5, name: 'test' }); },
        };
      });

      setup(`
        <div data-scope="detail-parent">
          <div data-scope="detail-child">
            <button data-on:click="update">Update</button>
          </div>
        </div>
      `);
      boot();

      $('[data-scope="detail-child"] button').trigger('click');
      expect(receivedDetail).toEqual({ id: 5, name: 'test' });
    });
  });

  describe('$parent', () => {
    it('returns nearest ancestor scope', () => {
      let parentScope: any;

      jqc.scope('parent-scope', () => {
        return { parentValue: signal('hello') };
      });

      jqc.scope('child-scope', ($el, $refs, initial, ctx) => {
        parentScope = ctx!.$parent;
        return {};
      });

      setup(`
        <div data-scope="parent-scope">
          <div data-scope="child-scope"></div>
        </div>
      `);
      boot();
      expect(parentScope).not.toBeNull();
      expect(parentScope.parentValue.value).toBe('hello');
    });

    it('returns null when no parent scope exists', () => {
      let parentScope: any = 'not-null';

      jqc.scope('orphan-scope', ($el, $refs, initial, ctx) => {
        parentScope = ctx!.$parent;
        return {};
      });

      setup('<div data-scope="orphan-scope"></div>');
      boot();
      expect(parentScope).toBeNull();
    });

    it('$parent skips non-scope ancestors', () => {
      let parentScope: any;

      jqc.scope('grandparent-scope', () => {
        return { level: signal('grandparent') };
      });

      jqc.scope('deep-child-scope', ($el, $refs, initial, ctx) => {
        parentScope = ctx!.$parent;
        return {};
      });

      setup(`
        <div data-scope="grandparent-scope">
          <div class="wrapper">
            <div class="inner">
              <div data-scope="deep-child-scope"></div>
            </div>
          </div>
        </div>
      `);
      boot();
      expect(parentScope).not.toBeNull();
      expect(parentScope.level.value).toBe('grandparent');
    });
  });

  describe('auto-cleanup on DOM removal', () => {
    it('destroy is called when scope element is removed from DOM', async () => {
      const destroySpy = vi.fn();

      jqc.scope('auto-cleanup', ($el, $refs, initial, ctx) => {
        ctx!.onDestroy(destroySpy);
        return { count: signal(0) };
      });

      setup(`
        <div id="container">
          <div data-scope="auto-cleanup" id="cleanup-target"></div>
        </div>
      `);
      boot();
      registry.observe(document);

      expect(destroySpy).not.toHaveBeenCalled();

      // Remove the element from DOM
      $('#cleanup-target').remove();

      // MutationObserver is async — wait for it
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(destroySpy).toHaveBeenCalledOnce();
      registry.disconnect();
    });

    it('nested scopes are destroyed deepest-first on parent removal', async () => {
      const order: string[] = [];

      jqc.scope('auto-parent', ($el, $refs, initial, ctx) => {
        ctx!.onDestroy(() => order.push('parent'));
        return {};
      });

      jqc.scope('auto-child', ($el, $refs, initial, ctx) => {
        ctx!.onDestroy(() => order.push('child'));
        return {};
      });

      setup(`
        <div id="outer">
          <div data-scope="auto-parent" id="auto-parent-el">
            <div data-scope="auto-child"></div>
          </div>
        </div>
      `);
      boot();
      registry.observe(document);

      // Remove parent (which contains child)
      $('#auto-parent-el').remove();

      await new Promise(resolve => setTimeout(resolve, 10));

      // Child should be destroyed before parent (deepest-first)
      expect(order).toEqual(['child', 'parent']);
      registry.disconnect();
    });
  });

  describe('backward compatibility', () => {
    it('existing 3-arg scope factories still work', () => {
      jqc.scope('compat-scope', ($el, $refs, initial) => {
        return { count: signal(initial?.count ?? 0) };
      });

      setup('<div data-scope="compat-scope" data-count="5"></div>');
      const instances = boot();
      expect(instances[0].scope.count.value).toBe(5);
      instances.forEach(i => i.destroy());
    });

    it('Tier 1 inline scopes still work', () => {
      setup('<div data-scope="{ count: 0 }"><span data-text="count"></span></div>');
      const instances = boot();
      expect($('span').text()).toBe('0');
      instances.forEach(i => i.destroy());
    });

    it('Tier 1 inline scopes get $dispatch', () => {
      setup('<div data-scope="{ count: 0 }"></div>');
      const instances = boot();
      expect(typeof instances[0].scope.$dispatch).toBe('function');
      instances.forEach(i => i.destroy());
    });
  });
});
