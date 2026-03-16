/**
 * JQC Hydration — Attach reactivity to server-rendered DOM.
 *
 * The server renders HTML with data attributes. The client "hydrates"
 * by reading data-state and attaching signals, effects, and events
 * WITHOUT re-rendering the DOM.
 *
 * ```html
 * <!-- Server-rendered -->
 * <div data-scope="counter" data-state='{"count":42}' data-cloak>
 *   <span data-text="count">42</span>
 *   <button data-on:click="count++">+</button>
 * </div>
 * ```
 *
 * ```ts
 * // Auto-hydrate: registry reads data-state and passes to scope factory
 * registry.hydrate();
 *
 * // Manual hydrate for custom setup:
 * hydrate('#counter', (ctx, state) => {
 *   const count = ctx.signal(state.count);
 *   ctx.effect(() => ctx.$refs.value.text(count.value));
 *   ctx.on('click', '[data-ref="inc"]', () => count.update(n => n + 1));
 * });
 * ```
 */

import { ComponentContext, type ComponentInstance } from './core';

let _hydrateSeq = 0;

export interface HydrateInstance {
  readonly ctx: ComponentContext<any>;
  destroy(): void;
}

/**
 * Hydrate a server-rendered element.
 * Reads data-state from the element, passes it to the setup function.
 * Does NOT modify the DOM — just attaches reactivity.
 */
export function hydrate<T extends Record<string, any> = Record<string, any>>(
  selectorOrEl: string | JQuery | HTMLElement,
  setup: (ctx: ComponentContext<any>, state: T) => void,
): HydrateInstance {
  const $root = $(selectorOrEl as any);
  if ($root.length === 0) {
    throw new Error(`[JQC] hydrate(): no element found for "${selectorOrEl}"`);
  }

  const stateAttr = $root.attr('data-state');
  let initialState: T = {} as T;
  if (stateAttr) {
    try {
      initialState = JSON.parse(stateAttr);
    } catch (e) {
      console.warn(`[JQC] hydrate(): invalid data-state JSON`, e);
    }
  }

  const ctx = new ComponentContext<any>($root, `hydrate-${++_hydrateSeq}`);

  ctx._runHook('beforeMount');

  try {
    setup(ctx, initialState);
  } catch (err) {
    ctx._handleError(err);
  }

  $root.removeAttr('data-cloak');
  $root.attr('data-jqc-attached', 'true');

  ctx._markMounted();
  ctx._runHook('mounted');

  return {
    ctx,
    destroy: () => ctx._destroy(),
  };
}
