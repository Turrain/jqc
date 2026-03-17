import { test, expect } from '@playwright/test';

test('capture console errors on datatable click', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push('PAGE ERROR: ' + err.message));

  await page.goto('/datatable.html');
  await page.waitForSelector('#dt1 th.sortable', { timeout: 5000 });

  await page.locator('#dt1 th.sortable').first().click();
  await page.waitForTimeout(300);

  console.log('Errors after click:', errors.length ? errors.join('\n') : 'NONE');

  // Check if sortKey changed by reading the scope
  const sortState = await page.evaluate(() => {
    const ths = document.querySelectorAll('#dt1 th');
    return Array.from(ths).map(th => ({
      text: th.textContent?.trim().substring(0, 10),
      cls: th.className,
    }));
  });
  console.log('TH state:', JSON.stringify(sortState));
});
