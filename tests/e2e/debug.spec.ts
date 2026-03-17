import { test, expect } from '@playwright/test';

test.describe('Framework core — debug page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/debug-event.html');
    await page.waitForTimeout(500);
  });

  // ── Test 1: attach() with data-val ──
  test('attach: data-val two-way binding', async ({ page }) => {
    const input = page.locator('#t1 input');
    const span = page.locator('#t1 span');
    await input.fill('hello');
    await expect(span).toHaveText('hello');
  });

  // ── Test 2: auto-render scope ──
  test('auto-render: template is injected', async ({ page }) => {
    const scope = page.locator('[data-scope="test-auto"]');
    // Template should have been injected — check for input and spans
    await expect(scope.locator('input')).toBeVisible();
    await expect(scope.locator('button')).toBeVisible();
  });

  test('auto-render: data-text shows initial value', async ({ page }) => {
    const spans = page.locator('[data-scope="test-auto"] span');
    // First span should show 'hello' (val signal initial)
    await expect(spans.first()).toHaveText('hello');
  });

  test('auto-render: data-val two-way binding', async ({ page }) => {
    const input = page.locator('[data-scope="test-auto"] input');
    const span = page.locator('[data-scope="test-auto"] span').first();
    await input.fill('world');
    await expect(span).toHaveText('world');
  });

  test('auto-render: button click calls method', async ({ page }) => {
    const button = page.locator('[data-scope="test-auto"] button');
    const countSpan = page.locator('[data-scope="test-auto"] span').last();
    await expect(countSpan).toHaveText('0');
    await button.click();
    await expect(countSpan).toHaveText('1');
    await button.click();
    await expect(countSpan).toHaveText('2');
  });

  // ── Test 3: manual scope (HTML in page) ──
  test('manual scope: data-val two-way binding', async ({ page }) => {
    const input = page.locator('[data-scope="test-manual"] input');
    const span = page.locator('[data-scope="test-manual"] span').first();
    await input.fill('search term');
    await expect(span).toHaveText('search term');
  });

  test('manual scope: button click calls method', async ({ page }) => {
    const button = page.locator('[data-scope="test-manual"] button');
    const countSpan = page.locator('[data-scope="test-manual"] span').last();
    await expect(countSpan).toHaveText('0');
    await button.click();
    await expect(countSpan).toHaveText('1');
  });
});

test.describe('Element-level data-for', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/debug-for.html');
    await page.waitForTimeout(500);
  });

  test('data-val works (basic)', async ({ page }) => {
    const input = page.locator('#t1 input');
    const span = page.locator('#t1 span');
    await input.fill('test');
    await expect(span).toHaveText('test');
  });

  test('data-for on th renders column headers', async ({ page }) => {
    const headers = page.locator('[data-scope] table thead th');
    await expect(headers).toHaveCount(2);
    await expect(headers.first()).toHaveText('Alpha');
    await expect(headers.last()).toHaveText('Beta');
  });

  test('data-for on tr renders rows', async ({ page }) => {
    const rows = page.locator('[data-scope] table:last-of-type tbody tr');
    await expect(rows).toHaveCount(2);
  });

  test('nested data-for renders cells with correct values', async ({ page }) => {
    const firstRowCells = page.locator('[data-scope] table:last-of-type tbody tr').first().locator('td');
    await expect(firstRowCells.first()).toHaveText('hello');
    await expect(firstRowCells.last()).toHaveText('world');
  });
});

test.describe('Datatable — core features', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/datatable.html');
    await page.waitForSelector('.dt-shell[data-jqc-attached]', { timeout: 5000 });
    await page.waitForTimeout(300);
  });

  test('renders with data', async ({ page }) => {
    // Should have rows in the first datatable
    const rows = page.locator('#dt1 tbody tr');
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
  });

  test('shows item count', async ({ page }) => {
    const countText = page.locator('#dt1 .dt-pginfo').first();
    await expect(countText).toContainText('100');
  });

  test('pagination works — next/prev', async ({ page }) => {
    const pageSpan = page.locator('#dt1 .dt-pag span');
    await expect(pageSpan).toHaveText('1');

    // Click next
    await page.locator('#dt1 .dt-pag button:last-child').click();
    await expect(pageSpan).toHaveText('2');

    // Click prev
    await page.locator('#dt1 .dt-pag button:first-child').click();
    await expect(pageSpan).toHaveText('1');
  });

  test('search filters rows', async ({ page }) => {
    const input = page.locator('#dt1 .dt-search-box input');
    await input.fill('Alice');
    // Wait for debounce
    await page.waitForTimeout(400);
    // Should have fewer rows
    const rows = page.locator('#dt1 tbody tr[data-rid]');
    const count = await rows.count();
    expect(count).toBeLessThanOrEqual(10);
    expect(count).toBeGreaterThan(0);
  });

  test('sorting works — click header', async ({ page }) => {
    // Click Name header to sort
    const nameHeader = page.locator('#dt1 th.sortable', { hasText: 'Name' });
    if (await nameHeader.count() > 0) {
      await nameHeader.click();
      // Should have sorted class
      await expect(nameHeader).toHaveClass(/sorted/);
    }
  });

  test('row selection — click row', async ({ page }) => {
    const firstRow = page.locator('#dt1 tbody tr[data-rid]').first();
    await firstRow.click();
    // Selection bar should appear
    await expect(page.locator('#dt1 .dt-sel-bar')).toBeVisible();
  });

  test('per-page select changes page size', async ({ page }) => {
    const select = page.locator('#dt1 .dt-pp select');
    await select.selectOption('25');
    await page.waitForTimeout(200);
    const rows = page.locator('#dt1 tbody tr[data-rid]');
    const count = await rows.count();
    expect(count).toBeLessThanOrEqual(25);
  });
});
