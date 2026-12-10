import { test, expect, type Page } from '@playwright/test';
import { registerOrg, uid } from './helpers';

const token = (page: Page) => page.evaluate(() => localStorage.getItem('logi_token'));
async function api(page: Page, method: 'get' | 'post' | 'put', path: string, data?: unknown) {
  const res = await page.request[method](path, { data, headers: { Authorization: `Bearer ${await token(page)}` } });
  if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()} ${await res.text()}`);
  return res.json();
}

/** An org with a 1,000 L truck, two block sizes in one godown, and a dispatch of 40 + 10. */
async function seedDispatch(page: Page) {
  const org = await registerOrg(page, `Edit Items ${uid()}`);
  const reg = `ED${uid().toUpperCase()}`;
  const small = `Block 100 ${uid()}`;
  const large = `Block 125 ${uid()}`;
  await api(page, 'post', `/api/orgs/${org.id}/vehicles`, { registration_number: reg, capacity: 1000, unit: 'Litre' });
  const driver = await api(page, 'post', `/api/orgs/${org.id}/drivers`, { name: 'Deepak', license_number: `L${uid()}`, phone: '0' });
  await api(page, 'put', `/api/vehicles/${encodeURIComponent(reg)}/driver`, { driver_id: driver.data.id });
  const godown = await api(page, 'post', `/api/orgs/${org.id}/godowns`, { name: 'Factory yard', address: 'Supa' });
  await api(page, 'post', `/api/godowns/${godown.data.id}/stock`, { description: small, quantity: 60, volume_in_size: 12 });
  await api(page, 'post', `/api/godowns/${godown.data.id}/stock`, { description: large, quantity: 20, volume_in_size: 15 });
  const customer = await api(page, 'post', `/api/orgs/${org.id}/customers`, { name: `Site ${uid()}`, address: 'Ranjangaon', latitude: 18.75, longitude: 74.24 });
  const dispatch = await api(page, 'post', `/api/orgs/${org.id}/dispatch`, {
    customer_id: customer.data.id,
    line_items: [{ stock_description: small, requested_quantity: 40 }, { stock_description: large, requested_quantity: 10 }],
  });
  const stockOf = async (description: string) => {
    const g = await api(page, 'get', `/api/godowns/${godown.data.id}`);
    return (g.data.stock as { description: string; quantity: number }[]).find(s => s.description === description)?.quantity;
  };
  return { dispatchId: dispatch.data.id as string, small, large, stockOf };
}

test('edit a pending dispatch\'s items and see the stock follow', async ({ page }) => {
  const { dispatchId, small, large, stockOf } = await seedDispatch(page);
  await page.goto('/dispatches');
  const row = page.locator('tr', { hasText: dispatchId.slice(0, 8) });
  await row.getByRole('button', { name: 'Edit items' }).click();

  // 55 of the small size (only 20 left on the shelf, plus this dispatch's own 40), drop the large size.
  await page.getByRole('spinbutton', { name: small, exact: true }).fill('55');
  await page.getByRole('button', { name: `Remove ${large}` }).click();
  await page.getByRole('button', { name: /save items/i }).click();

  await expect(row.getByText('×55')).toBeVisible();
  await expect(row.getByText(large)).toHaveCount(0);
  expect(await stockOf(small)).toBe(5);
  expect(await stockOf(large)).toBe(20);
});

test('a load too big for the truck is refused with the reason, and nothing changes', async ({ page }) => {
  const { dispatchId, small, stockOf } = await seedDispatch(page);
  await page.goto('/dispatches');
  const row = page.locator('tr', { hasText: dispatchId.slice(0, 8) });
  await row.getByRole('button', { name: 'Edit items' }).click();

  await page.getByRole('spinbutton', { name: small, exact: true }).fill('60'); // 60 x 12 + 10 x 15 = 870 L fits, so push the other line too
  await page.getByRole('spinbutton', { name: /Block 125/ }).fill('20'); // 720 + 300 = 1,020 L > 1,000 L
  await page.getByRole('button', { name: /save items/i }).click();

  await expect(page.getByText(/needs capacity 1020/)).toBeVisible();
  expect(await stockOf(small)).toBe(20);
  await page.reload();
  await expect(row.getByText('×40')).toBeVisible();
});

test('Edit items is gone once the dispatch is loaded', async ({ page }) => {
  const { dispatchId } = await seedDispatch(page);
  for (const status of ['CONFIRMED', 'LOADED']) {
    await api(page, 'put', `/api/dispatches/${dispatchId}/status`, { status });
  }
  await page.goto('/dispatches');
  const row = page.locator('tr', { hasText: dispatchId.slice(0, 8) });
  await expect(row.getByText('LOADED')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Edit items' })).toHaveCount(0);
});
