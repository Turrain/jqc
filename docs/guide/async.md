# Async Resources

`resource()` wraps an async fetcher with reactive `data`, `loading`, `error`, and
`state` signals. Inspired by Solid.js `createResource`, it handles the entire
fetch lifecycle so you never have to manually juggle loading flags and error
states.

```ts
import { resource } from 'jqc';
```

## Simple Fetch

Pass a fetcher function that returns a `Promise`. The resource fetches immediately
on creation.

```ts
const users = resource(() =>
  fetch('/api/users').then(r => r.json())
);

// users.loading.value === true while in flight
// users.data.value    === the parsed JSON when done
// users.error.value   === null (or an Error if rejected)
// users.state.value   === 'loading' → 'ready' (or 'error')
```

## Reactive Source

Pass a source signal (or getter function) as the first argument. The resource
automatically refetches whenever the source changes.

```ts
import { signal, resource } from 'jqc';

const userId = signal(1);

const user = resource(userId, (id) =>
  fetch(`/api/users/${id}`).then(r => r.json())
);

// Fetches user 1 immediately.
// Change the source and it refetches:
userId.value = 2;
// user.loading.value flips to true, then user.data.value updates with user 2.
```

The fetcher receives the current source value as its argument. If the source
changes while a request is in-flight, the stale response is automatically
discarded -- only the latest fetch wins.

### Getter function as source

Instead of a signal, you can pass a getter function. This is useful when the
source is a computed expression:

```ts
const page = signal(1);
const search = signal('');

const results = resource(
  () => ({ page: page.value, q: search.value }),
  ({ page, q }) =>
    fetch(`/api/search?page=${page}&q=${encodeURIComponent(q)}`)
      .then(r => r.json())
);

// Refetches when either page or search changes.
```

## Signals on the Resource

Every resource exposes four reactive signals:

| Signal | Type | Description |
| --- | --- | --- |
| `data` | `Signal<T \| undefined>` | The resolved value. `undefined` until the first successful fetch. |
| `loading` | `Signal<boolean>` | `true` while the fetcher promise is pending. |
| `error` | `Signal<Error \| null>` | The rejection error, or `null` on success. |
| `state` | `Signal<ResourceState>` | One of `'idle'`, `'loading'`, `'ready'`, `'error'`. |

```ts
type ResourceState = 'idle' | 'loading' | 'ready' | 'error';
```

Use them in effects to react to state transitions:

```ts
import { effect, resource } from 'jqc';

const posts = resource(() => fetch('/api/posts').then(r => r.json()));

effect(() => {
  if (posts.loading.value) {
    showSpinner();
    return;
  }
  if (posts.error.value) {
    showError(posts.error.value.message);
    return;
  }
  renderPosts(posts.data.value);
});
```

## refetch()

Manually re-trigger the fetcher. With a source-based resource, it uses the current
source value. Without a source, it re-runs the same fetcher.

```ts
const posts = resource(() => fetch('/api/posts').then(r => r.json()));

// Re-fetch on button click
$('#refresh').on('click', () => posts.refetch());
```

This is useful for pull-to-refresh, retry-after-error, and polling patterns:

```ts
import { useInterval, resource } from 'jqc';

const feed = resource(() => fetch('/api/feed').then(r => r.json()));

// Poll every 30 seconds
useInterval(() => feed.refetch(), 30_000);
```

## mutate()

Overwrite the cached data without triggering a new fetch. Useful for optimistic
updates.

```ts
const todos = resource(() =>
  fetch('/api/todos').then(r => r.json())
);

async function addTodo(text) {
  // Optimistic update: show it immediately
  const current = todos.data.peek() ?? [];
  const optimistic = { id: Date.now(), text, done: false };
  todos.mutate([...current, optimistic]);

  // Then persist to the server
  try {
    await fetch('/api/todos', {
      method: 'POST',
      body: JSON.stringify({ text }),
      headers: { 'Content-Type': 'application/json' },
    });
    // Refetch to get the real server-assigned ID
    todos.refetch();
  } catch (err) {
    // Revert on failure
    todos.mutate(current);
  }
}
```

Calling `mutate(value)` sets `data` to the new value, clears any error, sets
`loading` to `false`, and sets `state` to `'ready'`.

## Full Resource Interface

```ts
interface Resource<T> {
  readonly data: Signal<T | undefined>;
  readonly loading: Signal<boolean>;
  readonly error: Signal<Error | null>;
  readonly state: Signal<ResourceState>;
  refetch(): void;
  mutate(value: T): void;
}
```

## Overload Signatures

```ts
// Simple fetch (no source)
function resource<T>(
  fetcher: () => Promise<T>,
): Resource<T>;

// Reactive source + fetcher
function resource<T, S>(
  source: Signal<S> | (() => S),
  fetcher: (sourceValue: S) => Promise<T>,
): Resource<T>;
```

## Real-World Example

A user profile page that loads a user by ID from the URL, displays loading and
error states, and allows editing with optimistic updates.

```ts
import { jqc, signal, resource, effect, useEffect } from 'jqc';

jqc.scope('user-profile', ($el, $refs) => {
  // Source: reactive user ID (could come from a router or data attribute)
  const userId = signal(Number($el.data('user-id')));

  // Resource: auto-fetches when userId changes
  const user = resource(userId, (id) =>
    fetch(`/api/users/${id}`, {
      headers: { 'Accept': 'application/json' },
    }).then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
  );

  // Editing state
  const editing = signal(false);
  const draft = signal('');

  function startEdit() {
    draft.value = user.data.peek()?.name ?? '';
    editing.value = true;
  }

  async function saveEdit() {
    const newName = draft.peek();
    const current = user.data.peek();

    // Optimistic update
    if (current) {
      user.mutate({ ...current, name: newName });
    }
    editing.value = false;

    try {
      await fetch(`/api/users/${userId.peek()}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName }),
      });
    } catch {
      // Revert on failure and refetch
      if (current) user.mutate(current);
      user.refetch();
    }
  }

  return {
    user: user.data,
    loading: user.loading,
    error: user.error,
    editing,
    draft,
    startEdit,
    saveEdit,
    retry: () => user.refetch(),
  };
});
```

```html
<div data-scope="user-profile" data-user-id="42">
  <!-- Loading state -->
  <div data-show="loading" class="spinner">Loading...</div>

  <!-- Error state -->
  <div data-show="error" class="error">
    <span data-text="error?.message">Something went wrong</span>
    <button data-on:click="retry()">Retry</button>
  </div>

  <!-- Ready state -->
  <div data-show="user" data-hide="loading">
    <h2 data-text="user?.name" data-hide="editing"></h2>

    <input
      data-show="editing"
      data-val="draft"
      type="text"
      data-on:keydown.enter="saveEdit()"
    />

    <button data-on:click="startEdit()" data-hide="editing">Edit</button>
    <button data-on:click="saveEdit()" data-show="editing">Save</button>
  </div>
</div>
```

## Stale Response Handling

When the source changes rapidly (e.g., the user types quickly into a search box),
multiple fetches may overlap. `resource()` tracks a version counter internally.
When a response arrives, it checks whether it is still the latest request. If a
newer fetch has been started, the stale response is silently discarded.

```
userId = 1  →  fetch /api/users/1  ─── (slow) ───→  ✗ discarded
userId = 2  →  fetch /api/users/2  ── (fast) ──→  ✓ data = user 2
```

You do not need to manage `AbortController` or race conditions yourself.
