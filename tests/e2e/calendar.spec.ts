import { test, expect } from '@playwright/test';

test.describe('Calendar — Minimal', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.cal-minimal [data-cloak]', { state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForSelector('.cal-minimal .cal-grid span', { timeout: 5000 });
  });

  test('shows current month title', async ({ page }) => {
    const title = await page.locator('.cal-minimal .cal-header span').textContent();
    const now = new Date();
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    expect(title).toContain(months[now.getMonth()]);
    expect(title).toContain(String(now.getFullYear()));
  });

  test('renders 42 day cells', async ({ page }) => {
    const cells = page.locator('.cal-minimal .cal-grid span');
    await expect(cells).toHaveCount(42);
  });

  test('navigates to next month', async ({ page }) => {
    const titleBefore = await page.locator('.cal-minimal .cal-header span').textContent();
    await page.locator('.cal-minimal .cal-header button:last-child').click();
    const titleAfter = await page.locator('.cal-minimal .cal-header span').textContent();
    expect(titleAfter).not.toBe(titleBefore);
  });

  test('navigates to previous month', async ({ page }) => {
    const titleBefore = await page.locator('.cal-minimal .cal-header span').textContent();
    await page.locator('.cal-minimal .cal-header button:first-child').click();
    const titleAfter = await page.locator('.cal-minimal .cal-header span').textContent();
    expect(titleAfter).not.toBe(titleBefore);
  });

  test('selects a day on click', async ({ page }) => {
    const day15 = page.locator('.cal-minimal .cal-grid span:not(.cal-outside)', { hasText: /^15$/ }).first();
    await day15.click();
    await expect(day15).toHaveClass(/cal-selected/);
    const selectedText = await page.locator('.cal-minimal .cal-footer small span').textContent();
    expect(selectedText).toContain('15');
  });

  test('today button selects today', async ({ page }) => {
    await page.locator('.cal-minimal .cal-footer button').click();
    const today = new Date().getDate();
    const selectedText = await page.locator('.cal-minimal .cal-footer small span').textContent();
    expect(selectedText).toContain(String(today).padStart(2, '0'));
  });
});

test.describe('Calendar — Styled', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.cal-styled .cal-grid span', { timeout: 5000 });
  });

  test('renders grid with weekend classes', async ({ page }) => {
    const weekendCells = page.locator('.cal-styled .cal-grid span.cal-weekend');
    const count = await weekendCells.count();
    expect(count).toBeGreaterThan(0);
  });

  test('today cell has cal-today class', async ({ page }) => {
    const todayCells = page.locator('.cal-styled .cal-grid span.cal-today');
    await expect(todayCells).toHaveCount(1);
  });
});

test.describe('Calendar — Date Picker', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.cal-picker', { timeout: 5000 });
  });

  test('dropdown is hidden by default', async ({ page }) => {
    const dropdown = page.locator('.cal-picker-dropdown');
    await expect(dropdown).toBeHidden();
  });

  test('clicking input opens dropdown', async ({ page }) => {
    await page.locator('.cal-picker-input input').click();
    const dropdown = page.locator('.cal-picker-dropdown');
    await expect(dropdown).toBeVisible();
  });

  test('selecting a date closes dropdown and fills input', async ({ page }) => {
    await page.locator('.cal-picker-input input').click();
    await page.waitForSelector('.cal-picker-dropdown .cal-grid span', { timeout: 5000 });
    const day10 = page.locator('.cal-picker-dropdown .cal-grid span:not(.cal-outside)', { hasText: /^10$/ }).first();
    await day10.click();
    await expect(page.locator('.cal-picker-dropdown')).toBeHidden();
    const inputVal = await page.locator('.cal-picker-input input').inputValue();
    expect(inputVal).toContain('10');
  });

  test('close button closes dropdown', async ({ page }) => {
    await page.locator('.cal-picker-input input').click();
    await expect(page.locator('.cal-picker-dropdown')).toBeVisible();
    await page.locator('.cal-picker-dropdown .cal-footer button:last-child').click();
    await expect(page.locator('.cal-picker-dropdown')).toBeHidden();
  });
});
