// The log-pressure banner against a real server: its metrics say the event log pushed out older entries; the banner
// says so, with the cap in force, until it is dismissed.
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const open = (page: import('@playwright/test').Page, origin: string) => page.goto(`${origin}/mockserver/dashboard/?lang=en#/dashboard`);

test('the log-pressure banner tells of evicted entries until dismissed', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'configuration', { metricsEnabled: true, maxLogEntries: 5 });
  for (let i = 0; i < 10; i++) await fetch(`${ownServer.origin}/p${i}`);
  await open(page, ownServer.origin);
  const banner = page.getByRole('status').filter({ hasText: 'The event log is full' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('the log keeps at most 5 entries');
  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toHaveCount(0);
});

test('no banner while metrics are off', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'configuration', { maxLogEntries: 5 });
  for (let i = 0; i < 10; i++) await fetch(`${ownServer.origin}/p${i}`);
  await open(page, ownServer.origin);
  await expect(page.getByRole('heading', { name: 'Log messages' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('status').filter({ hasText: 'The event log is full' })).toHaveCount(0);
});
