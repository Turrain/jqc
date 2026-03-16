/**
 * JQC v2 Examples — Every rendering pattern, from "zero JS templates" to "full control."
 *
 * RENDERING STRATEGIES (ordered by jQuery-naturalness):
 *
 *   A. DIRECTIVES (attach)   — HTML in page, JS is just data + methods. Alpine.js model.
 *   B. ATTACH MODE (define)  — HTML in page, signal-mode wiring. Stimulus model.
 *   C. TEMPLATE ELEMENT      — HTML in a <template> tag, cloned on mount.
 *   D. RENDER FUNCTION       — HTML generated in JS (last resort for dynamic/reusable stuff).
 *   E. REACTIVE LISTS         — each() with <template> + DOM diffing (no string concat)
 *   F. HEADLESS → STYLED     — Behavior/a11y separated from visuals.
 *   G. STORES                — External reactive state shared across components.
 *   H. AUTO-BOOT             — Register + auto-discover components on page.
 */

import { define, defineTemplate, defineHeadless, defineAsync, logger, persist, undoable, validate } from './core';
import { signal, computed, batch, watch, nextTick } from './reactivity';
import { resource } from './async';
import { writable, readable, derived } from './stores';
import { html, css, each, clone, refs } from './template';
import { attach, register, boot, registerDirective, registry, jqc } from './directives';
import { hydrate } from './hydrate';
import type { Signal } from './reactivity';

// ╔═══════════════════════════════════════════════════════════════╗
// ║  A. DIRECTIVES — Zero JS templates. HTML is the source.      ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * HTML (lives in your .html file):
 * ```html
 * <div id="counter">
 *   <button data-on:click="dec">−</button>
 *   <span data-text="display">0</span>
 *   <button data-on:click="inc">+</button>
 *
 *   <label>
 *     Step: <input data-val="step" type="number" value="1" min="1" />
 *   </label>
 *
 *   <span data-show="isNegative" style="color:red">Gone negative!</span>
 * </div>
 * ```
 *
 * That's it. No JS template. No render function. No html``. Just HTML.
 */
export function mountDirectiveCounter() {
  return attach('#counter', () => {
    const count = signal(0);
    const step = signal(1);

    return {
      count,
      step,
      display: computed(() => String(count.value)),
      isNegative: computed(() => count.value < 0),
      inc: () => count.update(n => n + step.peek()),
      dec: () => count.update(n => n - step.peek()),
    };
  });
}

/**
 * Two-way binding + computed derived values.
 *
 * HTML:
 * ```html
 * <div id="bmi">
 *   <label>Height (cm): <input data-val="height" type="number" /></label>
 *   <label>Weight (kg): <input data-val="weight" type="number" /></label>
 *   <div>BMI: <strong data-text="bmi">–</strong> (<span data-text="category"></span>)</div>
 *   <div data-class:underweight="isUnder"
 *        data-class:normal="isNormal"
 *        data-class:overweight="isOver"
 *        class="bar"></div>
 * </div>
 * ```
 */
export function mountBMI() {
  return attach('#bmi', () => {
    const height = signal(170);
    const weight = signal(70);
    const raw = computed(() => {
      const h = height.value / 100;
      return h > 0 ? weight.value / (h * h) : 0;
    });
    return {
      height,
      weight,
      bmi: computed(() => raw.value.toFixed(1)),
      category: computed(() => {
        const b = raw.value;
        if (b < 18.5) return 'Underweight';
        if (b < 25) return 'Normal';
        return b < 30 ? 'Overweight' : 'Obese';
      }),
      isUnder: computed(() => raw.value < 18.5),
      isNormal: computed(() => raw.value >= 18.5 && raw.value < 25),
      isOver: computed(() => raw.value >= 25),
    };
  });
}

// ╔═══════════════════════════════════════════════════════════════╗
// ║  B. ATTACH MODE (define) — HTML in page, signal wiring.     ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * Scoped styles via css`` — `&` becomes a generated scope class.
 * Injected into <head> once, auto-scoped.
 */
const counterStyles = css`
  & {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: 'JetBrains Mono', monospace;
  }
  & button {
    width: 36px; height: 36px;
    border: 2px solid currentColor; border-radius: 8px;
    background: transparent; font-size: 18px; cursor: pointer;
    transition: all 0.15s ease;
  }
  & button:hover { background: rgba(0,0,0,0.05); transform: scale(1.05); }
  & [data-ref="value"] {
    font-size: 24px; font-weight: bold; min-width: 3ch; text-align: center;
  }
  & [data-ref="value"].negative { color: var(--danger, #ef4444); }
`;

/**
 * HTML (in your page):
 * ```html
 * <div id="counter">
 *   <button data-ref="dec">−</button>
 *   <span data-ref="value">0</span>
 *   <button data-ref="inc">+</button>
 * </div>
 * ```
 *
 * No render function. No HTML strings. Just wire up existing DOM with signals.
 */
export const AttachCounter = define({
  name: 'counter',
  styles: counterStyles,

  setup(ctx) {
    const count = ctx.signal(0);

    ctx.effect(() => ctx.$refs.value.text(count.value));
    ctx.effect(() => ctx.$refs.value.toggleClass('negative', count.value < 0));

    ctx.on('click', '[data-ref="dec"]', () => count.update(n => n - 1));
    ctx.on('click', '[data-ref="inc"]', () => count.update(n => n + 1));
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  C. TEMPLATE ELEMENT — HTML in <template>, cloned on mount  ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * HTML:
 * ```html
 * <template id="user-card-tpl">
 *   <div class="user-card">
 *     <img data-ref="avatar" />
 *     <h3 data-ref="name"></h3>
 *     <p data-ref="email"></p>
 *     <button data-ref="follow">Follow</button>
 *   </div>
 * </template>
 *
 * <div id="user-card"></div>
 * ```
 */
export const UserCard = define({
  name: 'user-card',
  render: '#user-card-tpl', // CSS selector → <template> element

  setup(ctx) {
    const user = ctx.signal({ name: '', email: '', avatar: '' });
    const following = ctx.signal(false);

    ctx.effect(() => {
      const u = user.value;
      ctx.$refs.name.text(u.name);
      ctx.$refs.email.text(u.email);
      ctx.$refs.avatar.attr({ src: u.avatar, alt: u.name });
    });

    ctx.effect(() => {
      ctx.$refs.follow
        .text(following.value ? 'Following ✓' : 'Follow')
        .toggleClass('active', following.value);
    });

    ctx.on('click', '[data-ref="follow"]', () => following.update(v => !v));
    ctx.listen('set-user', (data: { name: string; email: string; avatar: string }) => {
      user.value = data;
    });
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  D. RENDER FUNCTION — For truly dynamic / reusable stuff    ║
// ╚═══════════════════════════════════════════════════════════════╝

const modalStyles = css`
  & .backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.5);
    display: grid; place-items: center;
    opacity: 0; transition: opacity 0.2s ease;
  }
  & .backdrop.visible { opacity: 1; }
  & .dialog {
    background: white; border-radius: 12px; padding: 24px;
    max-width: 480px; width: 90%;
    transform: translateY(20px) scale(0.95);
    transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  }
  & .backdrop.visible .dialog { transform: translateY(0) scale(1); }
  & .close {
    float: right; background: none; border: none;
    font-size: 20px; cursor: pointer; padding: 4px 8px;
  }
`;

export const Modal = define({
  name: 'modal',
  styles: modalStyles,

  // html`` gives you editor syntax highlighting + array auto-join + null safety
  render: () => html`
    <div class="backdrop" data-ref="backdrop" style="display:none">
      <div class="dialog" data-ref="dialog" role="dialog" aria-modal="true">
        <button class="close" data-ref="close" aria-label="Close">×</button>
        <div data-ref="body"></div>
      </div>
    </div>
  `,

  setup(ctx) {
    const isOpen = ctx.signal(false);

    ctx.effect(() => {
      if (isOpen.value) {
        ctx.$refs.backdrop.show();
        requestAnimationFrame(() => ctx.$refs.backdrop.addClass('visible'));
      } else {
        ctx.$refs.backdrop.removeClass('visible');
        setTimeout(() => { if (!isOpen.peek()) ctx.$refs.backdrop.hide(); }, 250);
      }
    });

    ctx.on('click', '[data-ref="close"]', () => { isOpen.value = false; ctx.emit('close'); });
    ctx.on('click', '[data-ref="backdrop"]', function (e) {
      if (e.target === this) { isOpen.value = false; ctx.emit('close'); }
    });

    const onEsc = (e: JQuery.TriggeredEvent) => {
      if ((e.originalEvent as KeyboardEvent)?.key === 'Escape' && isOpen.peek()) {
        isOpen.value = false;
      }
    };
    $(document).on('keydown', onEsc as any);
    ctx.onDestroy(() => $(document).off('keydown', onEsc as any));

    ctx.listen('open', (content: string) => { ctx.$refs.body.html(content); isOpen.value = true; });
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  E. REACTIVE LISTS — each() + <template> + DOM diffing      ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * HTML:
 * ```html
 * <template id="todo-tpl">
 *   <li class="todo-item">
 *     <input data-ref="check" type="checkbox" />
 *     <span data-ref="text"></span>
 *     <button data-ref="delete">×</button>
 *   </li>
 * </template>
 *
 * <div id="todos">
 *   <input data-ref="input" placeholder="What needs to be done?" />
 *   <ul data-ref="list"></ul>
 *   <footer>
 *     <span data-ref="remaining"></span>
 *     <button data-ref="filterAll">All</button>
 *     <button data-ref="filterActive">Active</button>
 *     <button data-ref="filterDone">Done</button>
 *   </footer>
 * </div>
 * ```
 *
 * No innerHTML nuke. No .join(''). each() diffs by key, reuses nodes, animates.
 */
interface Todo { id: number; text: string; done: boolean }

const todoStyles = css`
  & .todo-item {
    display: flex; align-items: center; gap: 8px;
    padding: 8px 0; border-bottom: 1px solid #eee;
    transition: opacity 0.2s, transform 0.2s;
  }
  & .todo-item.todo-enter { opacity: 0; transform: translateX(-10px); }
  & .todo-item.todo-leave { opacity: 0; transform: translateX(10px); }
  & .todo-item.done [data-ref="text"] { text-decoration: line-through; opacity: 0.5; }
`;

export const TodoApp = define({
  name: 'todo',
  styles: todoStyles,

  setup(ctx) {
    const todos = ctx.signal<Todo[]>([]);
    const filter = ctx.signal<'all' | 'active' | 'done'>('all');
    let nextId = 1;

    const filtered = ctx.computed(() => {
      const f = filter.value;
      return todos.value.filter(t =>
        f === 'all' ? true : f === 'active' ? !t.done : t.done,
      );
    });

    const remaining = ctx.computed(() => todos.value.filter(t => !t.done).length);

    // Reactive list — clones <template id="todo-tpl"> per item, diffs by key
    const disposeList = each({
      $container: ctx.$refs.list,
      items: filtered,
      template: '#todo-tpl',
      key: (t) => t.id,
      enterClass: 'todo-enter',
      leaveClass: 'todo-leave',

      hydrate($el, todo) {
        const r = refs($el);
        r.text.text(todo.text);
        r.check.prop('checked', todo.done);
        $el.toggleClass('done', todo.done);

        r.check.on('change', () => {
          todos.update(list => list.map(t => t.id === todo.id ? { ...t, done: !t.done } : t));
        });
        r.delete.on('click', () => {
          todos.update(list => list.filter(t => t.id !== todo.id));
        });

        return () => { r.check.off(); r.delete.off(); };
      },
    });

    ctx.onDestroy(() => disposeList());

    ctx.effect(() => {
      ctx.$refs.remaining.text(`${remaining.value} item${remaining.value !== 1 ? 's' : ''} left`);
    });

    ctx.on('keydown', '[data-ref="input"]', function (e) {
      if ((e as JQuery.KeyDownEvent).key !== 'Enter') return;
      const text = ($(this).val() as string).trim();
      if (!text) return;
      todos.update(list => [...list, { id: nextId++, text, done: false }]);
      $(this).val('');
    });

    ctx.on('click', '[data-ref="filterAll"]', () => filter.value = 'all');
    ctx.on('click', '[data-ref="filterActive"]', () => filter.value = 'active');
    ctx.on('click', '[data-ref="filterDone"]', () => filter.value = 'done');

    ctx.effect(() => {
      const f = filter.value;
      ctx.$refs.filterAll.toggleClass('active', f === 'all');
      ctx.$refs.filterActive.toggleClass('active', f === 'active');
      ctx.$refs.filterDone.toggleClass('active', f === 'done');
    });
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  F. HEADLESS → STYLED                                       ║
// ╚═══════════════════════════════════════════════════════════════╝

interface TabsState {
  activeIndex: number;
  tabs: Array<{ id: string; label: string; content: string }>;
}

interface TabsSlots {
  [key: string]: Record<string, any>;
  tabList: {
    tabs: Array<{ id: string; label: string; isActive: boolean; attrs: string }>;
  };
  panel: { id: string; content: string; attrs: string };
}

export const HeadlessTabs = defineHeadless<TabsState, TabsSlots>({
  name: 'tabs',
  defaultState: () => ({ activeIndex: 0, tabs: [] }),

  setup(ctx) {
    ctx.on('click', '[data-tab-trigger]', function () {
      ctx.setState({ activeIndex: +$(this).attr('data-tab-index')! });
    });
    ctx.on('keydown', '[data-tab-trigger]', function (e) {
      const triggers = ctx.$root.find('[data-tab-trigger]');
      const idx = triggers.index(this);
      const len = triggers.length;
      let next = -1;
      const key = (e as JQuery.KeyDownEvent).key;
      if (key === 'ArrowRight') next = (idx + 1) % len;
      else if (key === 'ArrowLeft') next = (idx - 1 + len) % len;
      else if (key === 'Home') next = 0;
      else if (key === 'End') next = len - 1;
      if (next >= 0) { e.preventDefault(); triggers.eq(next).trigger('focus').trigger('click'); }
    });
  },

  slots(state) {
    const a = state.tabs[state.activeIndex];
    return {
      tabList: {
        tabs: state.tabs.map((tab, i) => ({
          id: tab.id, label: tab.label, isActive: i === state.activeIndex,
          attrs: `data-tab-trigger data-tab-index="${i}" role="tab" id="tab-${tab.id}" aria-selected="${i === state.activeIndex}" aria-controls="panel-${tab.id}" tabindex="${i === state.activeIndex ? 0 : -1}"`,
        })),
      },
      panel: {
        id: a?.id ?? '', content: a?.content ?? '',
        attrs: `role="tabpanel" id="panel-${a?.id ?? ''}" aria-labelledby="tab-${a?.id ?? ''}" tabindex="0"`,
      },
    };
  },

  template: (r) => html`<div class="tabs"><div role="tablist">${r.tabList}</div><div>${r.panel}</div></div>`,
});

export const MaterialTabs = HeadlessTabs.styled({
  name: 'tabs-material',
  defaultTheme: { active: '#1a73e8', text: '#5f6368', border: '#e0e0e0', font: 'system-ui' },
  css: (t, s) => `
    .${s} [role="tablist"] { display:flex; border-bottom:1px solid ${t.border}; font-family:${t.font}; }
    .${s} [data-tab-trigger] { padding:12px 24px; border:none; background:none; color:${t.text}; cursor:pointer; font-size:14px; font-weight:500; position:relative; transition:color .2s; }
    .${s} [data-tab-trigger][aria-selected="true"] { color:${t.active}; }
    .${s} [data-tab-trigger][aria-selected="true"]::after { content:''; position:absolute; bottom:-1px; left:0; right:0; height:3px; background:${t.active}; border-radius:3px 3px 0 0; }
    .${s} [data-tab-trigger]:hover { background:rgba(26,115,232,.04); }
    .${s} [role="tabpanel"] { padding:20px 4px; font-family:${t.font}; }
  `,
  slots: () => ({
    tabList: ({ tabs }) => tabs.map(t => html`<button ${t.attrs}>${t.label}</button>`).join(''),
    panel: ({ content, attrs }) => html`<div ${attrs}>${content}</div>`,
  }),
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  G. STORES — External state shared across components         ║
// ╚═══════════════════════════════════════════════════════════════╝

export const authStore = writable<{ name: string } | null>(null);
export const isLoggedIn = derived([authStore], ([u]) => u !== null);

export const clock = readable(new Date(), (set) => {
  const id = setInterval(() => set(new Date()), 1000);
  return () => clearInterval(id);
});

/**
 * HTML: `<div id="badge"><span data-ref="name">Guest</span> <span data-ref="time"></span></div>`
 */
export const UserBadge = define({
  name: 'user-badge',
  setup(ctx) {
    ctx.effect(() => ctx.$refs.name.text(authStore.value?.name ?? 'Guest'));
    ctx.effect(() => ctx.$refs.time.text(clock.value.toLocaleTimeString()));
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  H. AUTO-BOOT — register() + boot()                         ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```html
 * <div data-jqc="counter"><button data-on:click="dec">−</button><span data-text="count">0</span><button data-on:click="inc">+</button></div>
 * <div data-jqc="greeting"><input data-val="name" /><p data-text="msg">Hello!</p></div>
 * ```
 *
 * ```ts
 * register('counter', () => {
 *   const count = signal(0);
 *   return { count, inc: () => count.update(n=>n+1), dec: () => count.update(n=>n-1) };
 * });
 * register('greeting', () => {
 *   const name = signal('');
 *   return { name, msg: computed(() => name.value ? `Hello, ${name.value}!` : 'Hello!') };
 * });
 * $(boot); // auto-discovers all [data-jqc] on DOM ready
 * ```
 */

// ╔═══════════════════════════════════════════════════════════════╗
// ║  I. TIER 1 — Inline data-scope (Zero JS)                     ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * No JS file needed. Expression engine handles everything.
 *
 * ```html
 * <div data-scope="{ count: 0 }">
 *   <span data-text="count"></span>
 *   <button data-on:click="count++">+1</button>
 *   <button data-on:click="count--">-1</button>
 *   <span data-show="count > 5" style="color:green">Over 5!</span>
 * </div>
 *
 * <!-- Search filter — fully inline -->
 * <div data-scope="{ search: '', items: ['Apple', 'Banana', 'Cherry'] }">
 *   <input data-val="search" placeholder="Filter...">
 *   <template data-for="item in items">
 *     <div data-text="item"></div>
 *   </template>
 * </div>
 * ```
 */

// ╔═══════════════════════════════════════════════════════════════╗
// ║  J. TIER 2 — Named Scope (One Function)                      ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```html
 * <nav data-scope="dropdown" class="dropdown">
 *   <button data-on:click="toggle()">
 *     Menu <span data-text="open ? '▲' : '▼'"></span>
 *   </button>
 *   <ul data-show="open" data-on:click.outside="close()">
 *     <li><a href="/profile">Profile</a></li>
 *     <li><a href="/settings">Settings</a></li>
 *   </ul>
 * </nav>
 * ```
 */
jqc.scope('dropdown', () => ({
  open: signal(false),
  toggle() { (this as any).open.value = !(this as any).open.value; },
  close() { (this as any).open.value = false; },
}));

/**
 * ```html
 * <div data-scope="accordion">
 *   <button data-on:click="toggle(0)">Section 1</button>
 *   <div data-show="active === 0">Content 1</div>
 *   <button data-on:click="toggle(1)">Section 2</button>
 *   <div data-show="active === 1">Content 2</div>
 * </div>
 * ```
 */
jqc.scope('accordion', () => {
  const active = signal<number | null>(null);
  return {
    active,
    toggle(index: number) { active.value = active.peek() === index ? null : index; },
  };
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  K. EXPRESSION EVALUATION EXAMPLES                           ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * Expressions work in all directives — not just key lookup.
 *
 * ```html
 * <div id="expr-demo">
 *   <span data-text="count > 0 ? 'Positive' : count < 0 ? 'Negative' : 'Zero'"></span>
 *   <div data-class:highlight="count % 2 === 0">Even number highlight</div>
 *   <div data-show="count >= 10 && count <= 20">In range [10, 20]</div>
 *   <input data-val="count" type="range" min="-50" max="50" />
 *   <button data-on:click="count = 0">Reset</button>
 *   <button data-on:click="count = count * 2">Double</button>
 * </div>
 * ```
 */
export function mountExpressionDemo() {
  return attach('#expr-demo', () => {
    const count = signal(0);
    return { count };
  });
}

// ╔═══════════════════════════════════════════════════════════════╗
// ║  L. DATA-IF / DATA-FOR                                       ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```html
 * <div id="list-demo">
 *   <template data-if="items.length > 0">
 *     <h3>Items:</h3>
 *   </template>
 *
 *   <template data-for="item in items" data-key="item.id">
 *     <div>
 *       <span data-text="item.name"></span>
 *       <small data-text="'#' + item.id"></small>
 *     </div>
 *   </template>
 *
 *   <template data-if="items.length === 0">
 *     <p>No items yet.</p>
 *   </template>
 *
 *   <button data-on:click="addItem()">Add Item</button>
 * </div>
 * ```
 */
export function mountListDemo() {
  return attach('#list-demo', () => {
    let nextId = 1;
    const items = signal<Array<{ id: number; name: string }>>([]);
    return {
      items,
      addItem() {
        items.update(list => [...list, { id: nextId++, name: `Item ${nextId - 1}` }]);
      },
    };
  });
}

// ╔═══════════════════════════════════════════════════════════════╗
// ║  M. ENHANCED EVENT MODIFIERS                                  ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```html
 * <div id="modifier-demo">
 *   <!-- Key modifiers -->
 *   <input data-on:keydown.enter="submitSearch()" data-val="query"
 *          placeholder="Press Enter to search" />
 *
 *   <!-- Debounced input -->
 *   <input data-on:input.debounce.300="onSearch()" placeholder="Debounced search" />
 *
 *   <!-- Click outside -->
 *   <div data-show="menuOpen" data-on:click.outside="menuOpen = false">
 *     Dropdown menu (click outside to close)
 *   </div>
 *
 *   <!-- Window-level listener -->
 *   <div data-on:scroll.window.throttle.100="onScroll()">
 *     Scroll position: <span data-text="scrollY"></span>
 *   </div>
 *
 *   <!-- Ctrl+S shortcut -->
 *   <div data-on:keydown.ctrl.enter.window="save()">Press Ctrl+Enter to save</div>
 * </div>
 * ```
 */

// ╔═══════════════════════════════════════════════════════════════╗
// ║  N. WATCH / NEXTTICK / RESOURCE                               ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * watch() — old/new values, lazy by default.
 */
export function watchExample() {
  const count = signal(0);

  // Watch a single signal
  const stop = watch(count, (newVal, oldVal) => {
    console.log(`count changed: ${oldVal} → ${newVal}`);
  });

  // Watch with immediate
  watch(count, (val) => {
    console.log(`count is now: ${val}`);
  }, { immediate: true });

  // Watch multiple
  const firstName = signal('John');
  const lastName = signal('Doe');
  watch([firstName, lastName], ([f, l], [prevF, prevL]) => {
    console.log(`Name: ${prevF} ${prevL} → ${f} ${l}`);
  });

  return { count, stop, firstName, lastName };
}

/**
 * nextTick() — await DOM updates.
 */
export async function nextTickExample() {
  const count = signal(0);

  count.value = 42;
  await nextTick();
  // DOM is now updated
  console.log('DOM updated after nextTick');
}

/**
 * resource() — async data fetching with reactive source.
 */
export function resourceExample() {
  const userId = signal(1);

  // Fetches whenever userId changes
  const user = resource(userId, (id) =>
    fetch(`/api/users/${id}`).then(r => r.json())
  );

  // Simple fetch (no source)
  const config = resource(() =>
    fetch('/api/config').then(r => r.json())
  );

  return { userId, user, config };
}

// ╔═══════════════════════════════════════════════════════════════╗
// ║  O. TIER 3 — Full Component with ctx.use(), props, cssVar()  ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * Composable: reusable behavior as a function.
 */
function useLocalStorage<T>(key: string, initial: T) {
  return (ctx: any) => {
    const state = ctx.signal(initial);
    ctx.hook('mounted', () => {
      try {
        const saved = localStorage.getItem(key);
        if (saved) state.value = JSON.parse(saved);
      } catch { /* ignore */ }
    });
    ctx.effect(() => {
      localStorage.setItem(key, JSON.stringify(state.value));
    });
    return state;
  };
}

/**
 * ```html
 * <div id="data-table" data-props='{"url": "/api/users", "pageSize": 10}'></div>
 * ```
 */
export const DataViewer = define({
  name: 'data-viewer',
  props: {
    url: { type: 'string', required: true },
    pageSize: { type: 'number', default: 20 },
  },
  setup(ctx) {
    const page = ctx.signal(0);
    const theme = ctx.use(useLocalStorage('data-viewer-theme', 'light'));

    // Reactive CSS custom properties
    ctx.cssVar('--bg', () => theme.value === 'dark' ? '#1a1a1a' : '#ffffff');
    ctx.cssVar('--text', () => theme.value === 'dark' ? '#e0e0e0' : '#333333');

    ctx.effect(() => {
      console.log(`Fetching page ${page.value} from ${ctx.props.url.value}`);
    });

    ctx.on('click', '.next', () => page.update(p => p + 1));
    ctx.on('click', '.prev', () => page.update(p => Math.max(0, p - 1)));
    ctx.on('click', '.toggle-theme', () => {
      theme.value = theme.peek() === 'dark' ? 'light' : 'dark';
    });
  },
});

// ╔═══════════════════════════════════════════════════════════════╗
// ║  P. DEFINE ASYNC — Lazy Component Loading                     ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```ts
 * const HeavyEditor = defineAsync({
 *   loader: () => import('./editor').then(m => m.Editor),
 *   loading: () => '<div class="skeleton">Loading editor...</div>',
 *   error: (err) => `<div class="error">Failed: ${err.message}</div>`,
 *   timeout: 10000,
 * });
 *
 * HeavyEditor.mount($('#editor'));
 * ```
 */

// ╔═══════════════════════════════════════════════════════════════╗
// ║  Q. REGISTRY + OBSERVE                                        ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```ts
 * // Register scopes (Tier 2)
 * registry.scope('dropdown', dropdownFactory);
 * registry.scope('tabs', tabsFactory);
 *
 * // Register full components (Tier 3)
 * registry.component('ui/data-table', DataTable);
 * registry.component('ui/modal', ModalDef);
 *
 * // Register all under namespace
 * registry.componentAll('ui', { dataTable: DataTable, modal: ModalDef });
 *
 * // Auto-mount everything on page
 * registry.boot();
 *
 * // Watch for dynamically added elements
 * registry.observe();
 *
 * // Later: stop watching
 * registry.disconnect();
 * ```
 */

// ╔═══════════════════════════════════════════════════════════════╗
// ║  R. HYDRATION — Server-Rendered DOM                           ║
// ╚═══════════════════════════════════════════════════════════════╝

/**
 * ```html
 * <!-- Server renders this -->
 * <div data-scope="counter" data-state='{"count": 42}' data-cloak>
 *   <span data-text="count">42</span>
 *   <button data-on:click="count++">+</button>
 * </div>
 * ```
 *
 * ```ts
 * // Option 1: Auto-hydrate via registry
 * registry.hydrate();
 *
 * // Option 2: Manual hydrate with custom setup
 * hydrate('#counter', (ctx, state) => {
 *   const count = ctx.signal(state.count);
 *   ctx.effect(() => ctx.$refs.value.text(count.value));
 *   ctx.on('click', '[data-ref="inc"]', () => count.update(n => n + 1));
 * });
 * ```
 */
