# Calendar

A headless calendar scope with month navigation, day selection, and CSS grid layout.

## Quick Start

```ts
import 'jqc/calendar'; // or wherever your calendar.ts is
import { boot } from 'jqc';
boot();
```

```html
<div data-scope="calendar" data-cloak>
  <div class="cal-header">
    <button data-on:click="prev()">&larr;</button>
    <span data-text="title"></span>
    <button data-on:click="next()">&rarr;</button>
  </div>
  <div class="cal-weekdays">
    <span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>
  </div>
  <div class="cal-grid">
    <template data-for="day in grid" data-key="day.iso">
      <span data-text="day.date"
            data-on:click="select(day.iso)"
            data-class:cal-outside="!day.isCurrentMonth"
            data-class:cal-today="day.isToday"
            data-class:cal-selected="day.isSelected"></span>
    </template>
  </div>
  <button data-on:click="today()">Today</button>
</div>
```

```css
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
```

## Scope API

**State:** `month`, `year`, `selected`, `title`, `monthName`, `grid` (42 DayCell objects)

**Methods:** `prev()`, `next()`, `today()`, `select(iso)`

## DayCell

Each cell in the `grid` array:

```ts
interface DayCell {
  date: number;         // Day of month
  iso: string;          // "2026-03-17"
  isToday: boolean;
  isCurrentMonth: boolean;
  isSelected: boolean;
  isWeekend: boolean;
}
```

## Initial Data

```html
<div data-scope="calendar" data-month="2" data-year="2026">
```

`data-month` is 0-indexed (0 = January).
