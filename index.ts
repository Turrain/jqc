// ── Reactivity ──
export {
  Signal,
  Computed,
  ReactiveEffect,
  signal,
  computed,
  effect,
  batch,
  untracked,
} from './reactivity';

// ── Stores ──
export {
  writable,
  readable,
  derived,
  produce,
  type ReadableStore,
  type WritableStore,
  type Subscriber,
  type Unsubscribe,
  type Updater,
} from './stores';

// ── Templates & Styles ──
export {
  html,
  css,
  each,
  clone,
  refs,
  type ScopedStyle,
  type KeyFn,
  type ItemHydrator,
  type EachOptions,
} from './template';

// ── Directives ──
export {
  attach,
  register,
  boot,
  registerDirective,
  type Scope,
  type AttachInstance,
} from './directives';

// ── Core ──
export {
  // Component factories
  define,
  defineTemplate,
  defineHeadless,

  // Runtime class
  ComponentContext,

  // Built-in middleware
  logger,
  persist,
  undoable,
  debounceRender,
  validate,

  // Types
  type ComponentDefinition,
  type ComponentInstance,
  type SignalComponentOptions,
  type TemplateComponentOptions,
  type HeadlessOptions,
  type HeadlessDefinition,
  type StyledConfig,
  type Middleware,
  type LifecycleHook,
  type SlotFn,
  type ThemeTokens,
  type DeepPartial,
} from './core';
