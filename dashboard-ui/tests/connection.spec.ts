// The live connection: shown as connected, lost when the server stops (the chip at once, the banner after 8 s), and
// regained when it starts again on the same port.
import { expect, test } from './server.ts';

test('the connection is shown, lost and regained across a server restart', async ({ page, ownServer }) => {
  test.setTimeout(60_000);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en`);
  const chip = page.getByRole('banner').getByRole('status');
  await expect(chip).toHaveText('Connected');
  await expect(chip).toHaveAttribute('title', `Live feed from ${ownServer.origin}/`);
  await ownServer.stop();
  await expect(chip).toHaveText('Disconnected');
  const banner = page.getByRole('alert').filter({ hasText: 'is lost' });
  await expect(banner).toBeVisible({ timeout: 12_000 });
  await expect(banner).toContainText(`The connection to 127.0.0.1:${new URL(ownServer.origin).port} is lost`);
  await ownServer.start();
  await banner.getByRole('button', { name: 'Retry now' }).click();
  await expect(chip).toHaveText('Connected', { timeout: 20_000 });
  await expect(banner).toBeHidden();
});

test('the loss banner can be hidden for the length of the outage', async ({ page, ownServer }) => {
  test.setTimeout(60_000);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=ru`);
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Подключено');
  await ownServer.stop();
  const banner = page.getByRole('alert').filter({ hasText: 'потеряна' });
  await expect(banner).toBeVisible({ timeout: 12_000 });
  await banner.getByRole('button', { name: 'Скрыть до следующего обрыва' }).click();
  await expect(banner).toBeHidden();
  await page.waitForTimeout(1500);
  await expect(banner).toBeHidden();
});

test('frames arrive: the first one is marked for the timing budgets', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('first-frame').length)).toBe(1);
});
