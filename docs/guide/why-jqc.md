# Why JQC?

## The Real Problem

You have a jQuery codebase. It works. It makes money. But every new feature turns into this:

```js
// "Just add a filter to the product list"

$('#search').on('input', function() {
  const q = $(this).val().toLowerCase();
  updateList(q);
  updateCount(q);
  updateUrl(q);
  updateClearButton(q);
});

function updateList(q) {
  const filtered = products.filter(p => p.name.toLowerCase().includes(q));
  $('#list').empty();
  filtered.forEach(p => {
    $('#list').append(`<div class="product">
      <h3>${p.name}</h3>
      <span class="price">$${p.price}</span>
      ${p.inStock ? '<span class="badge">In Stock</span>' : ''}
      <button class="add-to-cart" data-id="${p.id}">Add</button>
    </div>`);
  });
  // Re-bind events because innerHTML nuked them
  $('.add-to-cart').off('click').on('click', function() {
    addToCart($(this).data('id'));
    updateCartCount();
    updateCartTotal();
    updateCartButton();
  });
}

function updateCount(q) {
  const count = products.filter(p => p.name.toLowerCase().includes(q)).length;
  $('#count').text(count + ' products');
  // Wait, we already filtered. Filter again? Cache it? Global variable?
}

function updateClearButton(q) {
  q ? $('#clear').show() : $('#clear').hide();
}

function updateUrl(q) {
  history.replaceState(null, '', q ? '?q=' + q : location.pathname);
}

// 3 months later: "can we also filter by category?"
// *nervous laughter*
```

Every piece of state is scattered. Every update function manually syncs the DOM. Adding a feature means touching 5 functions and hoping you didn't forget one.

## The Same Thing in JQC

```html
<div data-scope="product-list">
  <input data-val="search" placeholder="Search..." />
  <button data-show="search" data-on:click="search = ''">Clear</button>
  <span data-text="filtered.length + ' products'"></span>

  <template data-for="product in filtered" data-key="product.id">
    <div class="product">
      <h3 data-text="product.name"></h3>
      <span class="price" data-text="'$' + product.price"></span>
      <span class="badge" data-show="product.inStock">In Stock</span>
      <button data-on:click="addToCart(product.id)">Add</button>
    </div>
  </template>
</div>
```

```ts
jqc.scope('product-list', () => {
  const search = signal('');
  const products = signal(loadProducts());

  const filtered = computed(() => {
    const q = search.value.toLowerCase();
    if (!q) return products.value;
    return products.value.filter(p => p.name.toLowerCase().includes(q));
  });

  return {
    search, filtered,
    addToCart(id) { cart.update(c => [...c, id]); },
  };
});
```

That's it. No manual DOM sync. No event rebinding. No "did I forget to update that other element?" The `filtered` computed automatically reacts to `search` changes. Every directive automatically reacts to its signal. Add a category filter? One more signal, one more line in `computed`.

## Real Scenarios

### Scenario 1: Form Validation

**jQuery:**
```js
$('#email').on('blur', function() {
  const val = $(this).val();
  if (!val.includes('@')) {
    $(this).addClass('error');
    $('#email-error').text('Invalid email').show();
    $('#submit').prop('disabled', true);
  } else {
    $(this).removeClass('error');
    $('#email-error').hide();
    checkAllFields(); // manually re-check everything
  }
});

// Repeat for every field...
// Then checkAllFields() has to know about ALL fields
```

**JQC:**
```html
<form data-scope="signup">
  <input data-val="email" type="email" data-class:error="email && !emailValid" />
  <span data-show="email && !emailValid" class="error">Invalid email</span>

  <input data-val="password" type="password" data-class:error="password && !passwordValid" />
  <span data-show="password && !passwordValid" class="error">Min 8 characters</span>

  <button data-attr:disabled="!formValid" data-on:click.prevent="submit()">Sign Up</button>
</form>
```

```ts
jqc.scope('signup', () => {
  const email = signal('');
  const password = signal('');
  const emailValid = computed(() => email.value.includes('@'));
  const passwordValid = computed(() => password.value.length >= 8);
  const formValid = computed(() => emailValid.value && passwordValid.value);

  return { email, password, emailValid, passwordValid, formValid,
    submit() { /* formValid is guaranteed true here */ },
  };
});
```

Every validation is a computed. Every visual state is a directive. Add a new field? Add a signal and a computed. Nothing else changes.

### Scenario 2: Shopping Cart

**jQuery:**
```js
let cart = [];

function addToCart(id) {
  cart.push(id);
  renderCart();      // re-render the entire cart
  updateBadge();     // update the header badge
  updateTotal();     // recalculate total
  updateCheckout();  // enable/disable checkout button
  saveToStorage();   // persist to localStorage
}

function removeFromCart(id) {
  cart = cart.filter(i => i !== id);
  renderCart();      // same 5 calls again
  updateBadge();
  updateTotal();
  updateCheckout();
  saveToStorage();
}

// Forgot updateBadge() in removeFromCart? Badge shows wrong count.
// Added a discount feature? Now 8 functions to update.
```

**JQC:**
```ts
jqc.scope('cart', () => {
  const items = useLocalStorage('cart', []);
  // Everything else is derived automatically:
  const count = computed(() => items.value.length);
  const total = computed(() => items.value.reduce((s, i) => s + i.price, 0));
  const canCheckout = computed(() => count.value > 0);

  return {
    items, count, total, canCheckout,
    add(product) { items.update(c => [...c, product]); },
    remove(id) { items.update(c => c.filter(i => i.id !== id)); },
  };
});
```

```html
<span data-text="count" class="badge"></span>          <!-- auto-updates -->
<span data-text="'$' + total.toFixed(2)"></span>       <!-- auto-updates -->
<button data-attr:disabled="!canCheckout">Checkout</button>  <!-- auto-updates -->
```

One place to add. One place to remove. Everything else reacts. `useLocalStorage` handles persistence automatically. Add a discount? One more `computed`. Nothing else touches.

### Scenario 3: Live Dashboard

**jQuery:**
```js
// Poll every 5 seconds, manually update 12 different DOM elements
setInterval(async () => {
  const data = await fetch('/api/stats').then(r => r.json());
  $('#active-users').text(data.activeUsers);
  $('#revenue').text('$' + data.revenue.toFixed(2));
  $('#orders').text(data.orders);
  // ... 9 more updates
  // Oh, and animate the ones that changed
  if (data.activeUsers !== lastData.activeUsers) {
    $('#active-users').addClass('flash');
    setTimeout(() => $('#active-users').removeClass('flash'), 500);
  }
  // Repeat for each stat...
  lastData = data;
}, 5000);
```

**JQC:**
```html
<div data-scope="dashboard">
  <div data-text="stats.activeUsers" data-class:flash="statsChanged"></div>
  <div data-text="'$' + stats.revenue.toFixed(2)"></div>
  <div data-text="stats.orders"></div>
</div>
```

```ts
jqc.scope('dashboard', () => {
  const stats = signal({ activeUsers: 0, revenue: 0, orders: 0 });
  const prevStats = usePrevious(stats);
  const statsChanged = computed(() =>
    prevStats.value?.activeUsers !== stats.value.activeUsers
  );

  useInterval(async () => {
    stats.value = await fetch('/api/stats').then(r => r.json());
  }, 5000);

  return { stats, statsChanged };
});
```

## What JQC Does NOT Do

Let's be honest about the trade-offs:

- **Not a full framework** — No router, no SSR, no CLI. It's a library.
- **Needs jQuery** — It's built on jQuery. If you're starting fresh, Alpine.js or Vue might be better.
- **Expression sandbox isn't bulletproof** — Uses `new Function()` + AST validation. Don't put untrusted user input in directive expressions.
- **No component tree** — Scopes are flat. For deep component hierarchies, consider Vue/React.
- **Bundle size** — ~50KB gzipped on top of jQuery. Not the smallest option.

## When to Use JQC

Use JQC when:

- You have a working jQuery app and want to add reactivity
- You're enhancing server-rendered pages (Rails, Django, PHP, WordPress)
- Your team knows jQuery but not React/Vue
- You want progressive enhancement without a rewrite
- You need reactive UI but don't want a build step

Don't use JQC when:

- Starting a new SPA from scratch (use Vue/React)
- You don't have jQuery and don't want it
- You need SSR/SSG (use Next.js/Nuxt)
- Your app is already React/Vue and working fine

## The Migration Path

You don't have to rewrite anything. JQC is additive:

1. **Week 1:** Add `jqc` to your existing jQuery app. Keep everything.
2. **Week 2:** Convert one messy jQuery feature to a `data-scope`. Keep the rest.
3. **Week 3:** Convert another. The old jQuery code still works alongside JQC.
4. **Eventually:** Most interactive features use scopes. Plain jQuery handles the rest.

No big bang migration. No "rewrite in React" project that takes 6 months and ships nothing.
