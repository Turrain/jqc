# Types API

JQC exports TypeScript types for strict typing.

## Signal Types

```ts
import type { SignalValue, SignalValues, Signalify } from 'jqc';

type Count = SignalValue<Signal<number>>; // number

type Values = SignalValues<[Signal<number>, Signal<string>]>;
// [number, string]

type State = Signalify<{ count: number; name: string }>;
// { count: Signal<number>; name: Signal<string> }
```

## Scope Types

```ts
import type { ScopeFactory, TypedScope } from 'jqc';
import type { ScopeContext } from 'jqc';

// 3-arg (backward compatible)
const factory: ScopeFactory<MyScope, MyInitial> = ($el, $refs, initial) => ({ ... });

// 4-arg (with ScopeContext)
const factory2: ScopeFactory<MyScope, MyInitial> = ($el, $refs, initial, ctx) => ({ ... });
```

## Column Types

```ts
import type { ColumnDef, RowData } from 'jqc';

const cols: ColumnDef<{ id: number; name: string }>[] = [
  { key: 'id', label: 'ID' },     // ✓
  { key: 'name', label: 'Name' },  // ✓
  // { key: 'foo' }                // ✗ Type error
];
```

## Dev Helpers

```ts
import { isSignal, isComputed, assertSignal, validateColumns } from 'jqc';

assertSignal(value, 'count');  // throws if not Signal
validateColumns(columns);      // logs errors for invalid columns
```
