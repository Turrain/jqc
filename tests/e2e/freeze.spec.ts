import { test, expect } from '@playwright/test';

test('datatable click does not freeze page', async ({ page }) => {
  await page.goto('/datatable.html');
  await page.waitForSelector('#dt1 th.sortable', { timeout: 5000 });

  // Click should complete within 2 seconds (no infinite loop)
  const start = Date.now();
  await page.locator('#dt1 th.sortable').first().click();

  // If page froze, this would timeout
  await page.evaluate(() => document.title);
  const elapsed = Date.now() - start;

  console.log(`Click + evaluate took ${elapsed}ms`);
  expect(elapsed).toBeLessThan(3000);
});

test('datatable search does not freeze page', async ({ page }) => {
  await page.goto('/datatable.html');
  await page.waitForSelector('#dt1 input', { timeout: 5000 });

  const start = Date.now();
  await page.locator('#dt1 .dt-search-box input').fill('Alice');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.title);
  const elapsed = Date.now() - start;

  console.log(`Search took ${elapsed}ms`);
  expect(elapsed).toBeLessThan(3000);
});
