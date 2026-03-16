/**
 * JQC Headless Calendar — Tier 2 scope.
 *
 * Pure data + behavior. Zero markup. Zero styles.
 * HTML and CSS live in their own files.
 *
 * Usage:
 *   <div data-scope="calendar" data-month="2" data-year="2026">...</div>
 */

import { signal, computed, effect } from './reactivity';
import { jqc } from './directives';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface DayCell {
  date: number;
  month: number;
  year: number;
  iso: string;
  isToday: boolean;
  isCurrentMonth: boolean;
  isSelected: boolean;
  isWeekend: boolean;
  dayOfWeek: number;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function startDayOfWeek(year: number, month: number): number {
  // 0 = Monday ... 6 = Sunday (ISO week)
  const d = new Date(year, month, 1).getDay();
  return d === 0 ? 6 : d - 1;
}

function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function buildGrid(year: number, month: number, selectedIso: string | null): DayCell[] {
  const today = new Date();
  const todayIso = isoDate(today.getFullYear(), today.getMonth(), today.getDate());

  const totalDays = daysInMonth(year, month);
  const startDay = startDayOfWeek(year, month);

  const cells: DayCell[] = [];

  // Previous month fill
  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const prevDays = daysInMonth(prevYear, prevMonth);
  for (let i = startDay - 1; i >= 0; i--) {
    const d = prevDays - i;
    const dow = new Date(prevYear, prevMonth, d).getDay();
    const iso = isoDate(prevYear, prevMonth, d);
    cells.push({
      date: d, month: prevMonth, year: prevYear, iso,
      isToday: iso === todayIso,
      isCurrentMonth: false,
      isSelected: iso === selectedIso,
      isWeekend: dow === 0 || dow === 6,
      dayOfWeek: dow,
    });
  }

  // Current month
  for (let d = 1; d <= totalDays; d++) {
    const dow = new Date(year, month, d).getDay();
    const iso = isoDate(year, month, d);
    cells.push({
      date: d, month, year, iso,
      isToday: iso === todayIso,
      isCurrentMonth: true,
      isSelected: iso === selectedIso,
      isWeekend: dow === 0 || dow === 6,
      dayOfWeek: dow,
    });
  }

  // Next month fill (pad to 42 = 6 rows × 7 cols)
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    const dow = new Date(nextYear, nextMonth, d).getDay();
    const iso = isoDate(nextYear, nextMonth, d);
    cells.push({
      date: d, month: nextMonth, year: nextYear, iso,
      isToday: iso === todayIso,
      isCurrentMonth: false,
      isSelected: iso === selectedIso,
      isWeekend: dow === 0 || dow === 6,
      dayOfWeek: dow,
    });
  }

  return cells;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ─────────────────────────────────────────────
// Scope registration
// ─────────────────────────────────────────────

jqc.scope('calendar', ($el, _$refs, initial) => {
  const now = new Date();
  const month = signal(initial?.month != null ? initial.month : now.getMonth());
  const year = signal(initial?.year != null ? initial.year : now.getFullYear());
  const selected = signal<string | null>(initial?.selected ?? null);
  const pickerOpen = signal(false);

  const monthName = computed(() => MONTH_NAMES[month.value]);
  const title = computed(() => `${MONTH_NAMES[month.value]} ${year.value}`);
  const grid = computed(() => buildGrid(year.value, month.value, selected.value));

  // Computed grid split into weeks for easier template binding
  const weeks = computed(() => {
    const g = grid.value;
    const result: DayCell[][] = [];
    for (let i = 0; i < g.length; i += 7) {
      result.push(g.slice(i, i + 7));
    }
    return result;
  });

  // Auto-render grid into [data-ref="grid"] if present
  const $grid = $el.find('[data-ref="grid"]');
  if ($grid.length) {
    effect(() => {
      const cells = grid.value;
      const rows: string[] = [];
      for (let i = 0; i < cells.length; i += 7) {
        const week = cells.slice(i, i + 7);
        const tds = week.map(cell => {
          const cls: string[] = ['cal-day'];
          if (!cell.isCurrentMonth) cls.push('cal-outside');
          if (cell.isToday) cls.push('cal-today');
          if (cell.isSelected) cls.push('cal-selected');
          if (cell.isWeekend) cls.push('cal-weekend');
          return `<td class="${cls.join(' ')}" data-date="${cell.iso}">${cell.date}</td>`;
        }).join('');
        rows.push(`<tr>${tds}</tr>`);
      }
      $grid.html(`
        <thead><tr><th>Mo</th><th>Tu</th><th>We</th><th>Th</th><th>Fr</th><th>Sa</th><th>Su</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      `);
    });

    // Delegate click on day cells
    $el.on('click', '[data-date]', function () {
      selected.value = $(this).attr('data-date')!;
    });
  }

  return {
    month,
    year,
    selected,
    pickerOpen,
    monthName,
    title,
    grid,
    weeks,

    prev() {
      if (month.value === 0) {
        month.value = 11;
        year.update(y => y - 1);
      } else {
        month.update(m => m - 1);
      }
    },

    next() {
      if (month.value === 11) {
        month.value = 0;
        year.update(y => y + 1);
      } else {
        month.update(m => m + 1);
      }
    },

    today() {
      const now = new Date();
      month.value = now.getMonth();
      year.value = now.getFullYear();
      selected.value = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
    },

    select(iso: string) {
      selected.value = iso;
      pickerOpen.value = false;
    },

    isSelected(iso: string) {
      return selected.value === iso;
    },
  };
});
