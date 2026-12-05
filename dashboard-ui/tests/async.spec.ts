// Async against a real server: the empty state pointing to the spec import, then a loaded spec with its channels and
// counts, the message filter, and the view in Chinese. Recorded messages need a live broker; their table is covered
// by the model's unit tests.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const SPEC = {
  asyncapi: '2.6.0',
  info: { title: 'Orders API', version: '1.0.0' },
  channels: {
    'orders/created': { publish: { message: { payload: { type: 'object', properties: { orderId: { type: 'integer' } } } } } },
    'orders/shipped': { subscribe: { message: { payload: { type: 'string' }, examples: [{ payload: 'shipped!' }] } } },
  },
};
const load = (origin: string) => fetch(`${origin}/mockserver/asyncapi`, { method: 'PUT', body: JSON.stringify(SPEC) });
const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/async`);

test('points to the spec import while nothing is loaded', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.locator('.async-state')).toHaveText('No spec loaded');
  await expect(page.getByText(/No AsyncAPI spec is loaded/)).toBeVisible();
  await page.getByRole('link', { name: 'Load an AsyncAPI spec' }).click();
  await expect(page).toHaveURL(/#\/composer\?import=asyncapi/);
});

test('shows the loaded spec, its channels and the counts', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.locator('.async-state')).toHaveText('No spec loaded');
  expect((await load(ownServer.origin)).status).toBe(201);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('.async-state')).toHaveText('Spec only, no broker');
  await expect(page.getByTitle('The loaded AsyncAPI spec')).toHaveText('Orders API 2.6.0');
  await expect(page.getByRole('heading', { name: '2 channels' })).toBeVisible();
  const channels = page.getByRole('table', { name: 'Channels of the spec' });
  await expect(channels.getByRole('row').filter({ hasText: 'orders/shipped' })).toContainText('yes1');
  await expect(page.getByText('0 publishers')).toBeVisible();
  await expect(page.getByText('0 subscribers')).toBeVisible();
  await expect(page.getByText('No messages recorded yet.')).toBeVisible();
  await page.getByLabel('Filter messages').fill('orders');
  await expect(page.getByText('No messages recorded yet.')).toBeVisible();
});

test('Async speaks Chinese', async ({ page, ownServer }) => {
  await load(ownServer.origin);
  await open(page, ownServer.origin, 'zh');
  await expect(page.locator('.async-state')).toHaveText('仅有规范，无代理');
  await expect(page.getByRole('heading', { name: '2 个通道' })).toBeVisible();
});
