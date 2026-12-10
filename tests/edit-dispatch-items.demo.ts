import { test, expect, type Page } from '@playwright/test';
import { registerOrg, uid } from './helpers';

/**
 * A short narrated walk through **editing a dispatch's items**: an AAC block
 * order goes out, the customer changes it before loading, the dispatcher
 * edits the quantities and adds a size, and the godown stock follows.
 *
 * Watch it with `npm run test:e2e:demo:edit-dispatch-items` (headed, slowed).
 */
const token = (page: Page) => page.evaluate(() => localStorage.getItem('logi_token'));
async function api(page: Page, method: 'get' | 'post' | 'put', path: string, data?: unknown) {
  const res = await page.request[method](path, { data, headers: { Authorization: `Bearer ${await token(page)}` } });
  if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()} ${await res.text()}`);
  return res.json();
}

test('edit a dispatch\'s items', async ({ page }) => {
  test.slow();
  const org = await registerOrg(page, `Edit Items Demo ${uid()}`);
  const reg = `MH16${uid().toUpperCase()}`;
  let dispatchId = '';
  let godownId = '';

  await test.step('An order of 4" and 5" blocks goes out on the factory truck', async () => {
    await api(page, 'post', `/api/orgs/${org.id}/vehicles`, { registration_number: reg, capacity: 26667, unit: 'Litre' });
    const driver = await api(page, 'post', `/api/orgs/${org.id}/drivers`, { name: 'Deepak', license_number: `L${uid()}`, phone: '0' });
    await api(page, 'put', `/api/vehicles/${encodeURIComponent(reg)}/driver`, { driver_id: driver.data.id });
    const godown = await api(page, 'post', `/api/orgs/${org.id}/godowns`, { name: 'Factory yard', address: 'Supa' });
    godownId = godown.data.id;
    for (const [description, quantity, volume] of [
      ['AAC Block 600x200x100', 1500, 12], ['AAC Block 600x200x125', 600, 15], ['AAC Block 600x200x150', 400, 18],
    ] as const) {
      await api(page, 'post', `/api/godowns/${godownId}/stock`, { description, quantity, volume_in_size: volume, category: 'AAC Block' });
    }
    const customer = await api(page, 'post', `/api/orgs/${org.id}/customers`, { name: 'Lande - Ranjangaon', address: 'Ranjangaon', latitude: 18.75, longitude: 74.24 });
    const d = await api(page, 'post', `/api/orgs/${org.id}/dispatch`, {
      customer_id: customer.data.id,
      line_items: [
        { stock_description: 'AAC Block 600x200x100', requested_quantity: 1302 },
        { stock_description: 'AAC Block 600x200x125', requested_quantity: 500 },
      ],
    });
    dispatchId = d.data.id;
    await page.getByRole('link', { name: /dispatches/i }).first().click();
    await expect(page).toHaveURL(/\/dispatches$/);
    await page.waitForTimeout(2000);
  });

  const row = page.locator('tr', { hasText: dispatchId.slice(0, 8) });

  await test.step('The customer changes the order: 1,200 of the 4", 400 of the 5", and 100 of the 6"', async () => {
    await row.getByRole('button', { name: 'Edit items' }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('spinbutton', { name: 'AAC Block 600x200x100', exact: true }).fill('1200');
    await page.getByRole('spinbutton', { name: 'AAC Block 600x200x125', exact: true }).fill('400');
    await page.getByLabel('Add item').selectOption('AAC Block 600x200x150');
    await page.getByRole('spinbutton', { name: 'AAC Block 600x200x150', exact: true }).fill('100');
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: /save items/i }).click();
    await expect(row.getByText('×1200')).toBeVisible();
    await expect(row.getByText('×100')).toBeVisible();
    await page.waitForTimeout(2000);
  });

  await test.step('The yard stock follows: old quantities went back, new ones came out', async () => {
    const g = await api(page, 'get', `/api/godowns/${godownId}`);
    const qty = Object.fromEntries((g.data.stock as { description: string; quantity: number }[]).map(s => [s.description, s.quantity]));
    expect(qty['AAC Block 600x200x100']).toBe(300);
    expect(qty['AAC Block 600x200x125']).toBe(200);
    expect(qty['AAC Block 600x200x150']).toBe(300);
    await page.goto(`/godowns/${godownId}`);
    await page.waitForTimeout(3000);
  });

  await test.step('Once loaded, the items are locked', async () => {
    for (const status of ['CONFIRMED', 'LOADED']) {
      await api(page, 'put', `/api/dispatches/${dispatchId}/status`, { status });
    }
    await page.goto('/dispatches');
    await expect(row.getByText('LOADED')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Edit items' })).toHaveCount(0);
    await page.waitForTimeout(2500);
  });
});
