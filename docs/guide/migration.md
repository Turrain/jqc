# jQuery to JQC: Step by Step

A real booking calendar component, migrated from class-based jQuery to JQC in 5 steps. Each step is a small, safe change — no big-bang rewrite.

## The Original: Pure jQuery

A `BookingCalendar` class. 140 lines. Full `innerHTML` rebuild on every interaction. Manual event re-binding after each render.

```ts
class BookingCalendar {
  private container: HTMLElement;
  private year: number;
  private month: number;
  private selectedDate: string | null = null;
  private slotCounts: Record<string, number> = {};

  constructor(container: HTMLElement, private onDateSelect: (d: string) => void) {
    const now = new Date();
    this.container = container;
    this.year = now.getFullYear();
    this.month = now.getMonth();
    this.render();
  }

  setSlotCounts(counts: Record<string, number>) {
    this.slotCounts = counts;
    this.render();              // ← manual
  }

  private render() {
    // ...build entire HTML string...
    this.container.innerHTML = html;

    // Re-bind events (old ones were nuked by innerHTML)
    this.container.querySelector('.cal-prev')?.addEventListener('click', () => {
      this.month--;
      if (this.month < 0) { this.month = 11; this.year--; }
      this.slotCounts = {};
      this.render();            // ← manual
    });

    this.container.querySelector('.cal-next')?.addEventListener('click', () => {
      this.month++;
      if (this.month > 11) { this.month = 0; this.year++; }
      this.slotCounts = {};
      this.render();            // ← manual
    });

    this.container.querySelectorAll('.calendar-day.has-slots').forEach(el => {
      el.addEventListener('click', () => {
        this.selectedDate = el.dataset.date!;
        this.render();          // ← manual
        this.onDateSelect(this.selectedDate);
      });
    });
  }
}
```

**Problems:**
- `render()` called in 4 places — forget one and UI is wrong
- Events re-attached on every render (memory leaks if not careful)
- Full innerHTML rebuild even when only the selected date changed
- Class instance is opaque — no way to observe state changes from outside

---

## Step 1: jQuery Event Delegation

**What changes:** Replace `addEventListener` + re-binding with jQuery `.on()` delegation. Events survive innerHTML rebuilds.

```diff
- this.container.querySelector('.cal-prev')?.addEventListener('click', () => {
+ $el.on('click', '.cal-prev', () => {
```

Now events are bound once, on the container. `render()` no longer needs to re-attach them.

```ts
const $el = $(container);

// Bound ONCE — survives any innerHTML change
$el.on('click', '.cal-prev', () => {
  month--;
  if (month < 0) { month = 11; year--; }
  slotCounts = {};
  render();
});

$el.on('click', '.cal-next', () => {
  month++;
  if (month > 11) { month = 0; year++; }
  slotCounts = {};
  render();
});

$el.on('click', '.calendar-day.has-slots:not(.past)', function () {
  selectedDate = $(this).attr('data-date')!;
  render();
  onDateSelect(selectedDate);
});
```

**Result:** Events bound once. `render()` is simpler. Still called manually in 4 places.

---

## Step 2: Extract to a Scope Factory

**What changes:** Replace the class with `jqc.scope()`. Same code, just wrapped differently.

```diff
- class BookingCalendar {
-   constructor(container, onDateSelect) { ... }
- }
- new BookingCalendar(document.getElementById('cal'), onSelect);

+ jqc.scope('booking-calendar', ($el, $refs, initial) => {
+   // same variables, same events, same render()
+   return { ... };
+ });
+ // HTML: <div data-scope="booking-calendar">
+ boot();
```

The scope factory is just a function. No class, no constructor, no `this`. The HTML gets a `data-scope` attribute, and `boot()` wires it up.

```ts
jqc.scope('booking-calendar', ($el, $refs, initial) => {
  const now = new Date();
  let year = initial?.year ?? now.getFullYear();
  let month = initial?.month ?? now.getMonth();
  let selectedDate = null;
  let slotCounts = {};

  function render() {
    // same render logic
    $refs.title.text(`${MONTHS[month]} ${year}`);
    $refs.days.html(buildGridHtml());
  }

  $el.on('click', '.cal-prev', () => {
    if (month === 0) { month = 11; year--; } else { month--; }
    slotCounts = {};
    render();
  });

  // ...same event handlers...

  render();
  return { /* expose what you need */ };
});
```

```html
<div data-scope="booking-calendar" class="booking-calendar">
  <div class="calendar-header">
    <button class="cal-prev">&larr;</button>
    <span data-ref="title"></span>
    <button class="cal-next">&rarr;</button>
  </div>
  <div class="calendar-grid">
    <div class="calendar-weekday">Пн</div>
    <div class="calendar-weekday">Вт</div>
    <div class="calendar-weekday">Ср</div>
    <div class="calendar-weekday">Чт</div>
    <div class="calendar-weekday">Пт</div>
    <div class="calendar-weekday">Сб</div>
    <div class="calendar-weekday">Вс</div>
    <div data-ref="days"></div>
  </div>
</div>
```

**Result:** Same behavior. HTML is now in the `.html` file instead of a JS string. Initial data comes from `data-*` attributes or `jqc.init()`. Still using `let` + manual `render()`.

---

## Step 3: `let` → `signal`

**What changes:** Replace `let` variables with `signal()`. This is the key step.

```diff
- let year = initial?.year ?? now.getFullYear();
- let month = initial?.month ?? now.getMonth();
- let selectedDate = null;
- let slotCounts = {};
+ const year = signal(initial?.year ?? now.getFullYear());
+ const month = signal(initial?.month ?? now.getMonth());
+ const selectedDate = signal(null);
+ const slotCounts = signal({});
```

Access changes from `year` to `year.value`. Writes change from `year = 2026` to `year.value = 2026`.

```diff
  $el.on('click', '.cal-prev', () => {
-   if (month === 0) { month = 11; year--; }
-   else { month--; }
-   slotCounts = {};
+   if (month.value === 0) { month.value = 11; year.update(y => y - 1); }
+   else { month.update(m => m - 1); }
+   slotCounts.value = {};
-   render();
  });
```

**Result:** Same behavior. But notice: `render()` is gone from the event handler. Next step explains why.

---

## Step 4: `render()` → `effect()`

**What changes:** Replace the manual `render()` function with `effect()`. The effect runs automatically whenever any signal it reads changes.

```diff
- function render() {
-   $refs.title.text(`${MONTHS[month]} ${year}`);
-   $refs.days.html(buildGridHtml());
- }

+ effect(() => {
+   $refs.title.text(`${MONTHS[month.value]} ${year.value}`);
+ });

+ effect(() => {
+   $refs.days.html(buildGridHtml());
+   // reads year.value, month.value, selectedDate.value, slotCounts.value
+   // → re-runs when ANY of them change
+ });
```

Delete every `render()` call. The effects handle it:

```diff
  $el.on('click', '.cal-prev', () => {
    if (month.value === 0) { month.value = 11; year.update(y => y - 1); }
    else { month.update(m => m - 1); }
    slotCounts.value = {};
-   render();                // gone
    $el.trigger('monthchange');
  });
```

**Result:** No more `render()`. Change a signal → effects re-run → DOM updates. Impossible to forget an update.

---

## Step 5 (Optional): Add Directives

**What changes:** Move some bindings from JS to HTML using `data-*` directives. This is optional — the JS `effect()` approach from Step 4 is perfectly fine.

Replace the title effect:

```diff
- effect(() => {
-   $refs.title.text(`${MONTHS[month.value]} ${year.value}`);
- });
```

```html
<span data-text="title"></span>
```

```ts
const title = computed(() => `${MONTHS[month.value]} ${year.value}`);
```

Replace the grid `innerHTML` with `data-for`:

```html
<div data-for="day in grid" data-key="day.key"
     data-attr:class="day.classes"
     data-on:click="day.clickable ? selectDate(day.date) : null">
  <span data-text="day.num"></span>
  <span data-show="day.slots > 0 && !day.past" data-text="day.slots" class="slot-count"></span>
</div>
```

Replace jQuery `.on()` with `data-on`:

```diff
- $el.on('click', '.cal-prev', () => { ... });
+ <button data-on:click="prev">&larr;</button>
```

**Result:** HTML-first component. Logic in JS, presentation in HTML. But Step 4 is a perfectly valid stopping point.

---

## The 5 Steps, Summarized

| Step | What Changes | Risk | Benefit |
|------|-------------|------|---------|
| 1. Event delegation | `addEventListener` → `$el.on()` | None | No more re-binding |
| 2. Scope factory | `class` → `jqc.scope()` | Low | HTML in `.html`, config via attributes |
| 3. `let` → `signal` | Variable declarations | Low | Observable state |
| 4. `render()` → `effect()` | Delete render calls | Low | Auto-sync, no forgotten updates |
| 5. Directives (optional) | Move bindings to HTML | None | Declarative, less JS |

Each step is independent. You can stop at any step and have working code. Step 3 + 4 are the core win — everything else is convenience.

## Before & After

**Before (jQuery class):**
- 140 lines
- `render()` called in 4 places
- Events re-bound on every render
- Full innerHTML rebuild on any change
- Class instance, manual lifecycle

**After (JQC scope, Step 4):**
- 60 lines
- Zero manual DOM updates
- Events bound once
- Surgical updates via effects
- Plain function, automatic cleanup

**After (JQC scope, Step 5):**
- 40 lines of JS + declarative HTML
- Zero manual DOM updates
- `data-for` reuses DOM nodes for matched keys
- HTML-first — designer can modify layout without touching JS
