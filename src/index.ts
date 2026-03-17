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

// ── Reactivity (new) ──
export {
  watch,
  nextTick,
  type WatchOptions,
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
  escapeHtml,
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
  registry,
  jqc,
  ScopeContext,
  type Scope,
  type AttachInstance,
} from './directives';

// ── Core ──
export {
  // Component factories
  define,
  defineTemplate,
  defineHeadless, // @deprecated — prefer Tier 2 composables
  defineAsync,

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
  type HeadlessOptions, // @deprecated
  type HeadlessDefinition, // @deprecated
  type StyledConfig, // @deprecated
  type Middleware,
  type LifecycleHook,
  type SlotFn, // @deprecated
  type ThemeTokens,
  type DeepPartial,
  type PropDef,
  type AsyncComponentOptions,
} from './core';

// ── Async ──
export {
  resource,
  type Resource,
  type ResourceState,
} from './async';

// ── Hooks ──
export {
  fixedEffect,
  useEffect,
  useLocalStorage,
  useDebounce,
  useThrottle,
  useReducer,
  useMediaQuery,
  useWindowSize,
  useOnline,
  useInterval,
  useTimeout,
  useClickOutside,
  useHover,
  useFocus,
  useToggle,
  usePrevious,
  useCounter,
} from './hooks';

// ── Types ──
export type {
  ReactiveValue,
  ScopeProp,
  TypedScope,
  ScopeFactory,
  SignalValue,
  SignalValues,
  Signalify,
  DirectiveName,
  EventModifier,
  ValModifier,
  EditorType,
  ColumnDef,
  RowData,
  EffectDeps,
  EffectCleanup,
  Reducer,
  UseReducerReturn,
  StrictPropDef,
  PropsDef,
  SortDir,
  Density,
  RequireKeys,
} from './types';

// ── Dev helpers ──
export {
  isSignal,
  isComputed,
  assertSignal,
  assertNotSignal,
  validateScope,
  validateColumns,
  validatePropValue,
  errors as devErrors,
} from './dev';

