// The shell's gaps against a real server: one follow control in the bar for every live panel, the request filter and
// the log-pressure banner on Traffic and Trace, a breakpoint session released with its last workspace, the
// configuration dialog's generated-examples group and the analytics banner's Learn more link.
import type { Page } from '@playwright/test';
import { dispose, expect, startServer, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const bar = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^(Following|Paused)$/ });
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('the bar has one follow control that sets every live panel, and only where there are live panels', async ({ page, ownServer }) => {
  await fetch(`${ownServer.origin}/one`);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const control = bar(page);
  await expect(control).toHaveAccessibleName('Following');
  const chips = ['Log messages', 'Received requests', 'Proxied requests'].map((name) => panel(page, name).getByRole('button', { name: /^(Following|Paused)$/ }));
  for (const chip of chips) await expect(chip).toHaveText('Following');
  await control.click();
  await expect(control).toHaveAccessibleName('Paused');
  for (const chip of chips) await expect(chip).toHaveText('Paused');
  // one panel following again is not "all": the control stays paused, and a click makes every panel follow
  await chips[0]!.click();
  await expect(control).toHaveAccessibleName('Paused');
  await control.click();
  await expect(control).toHaveAccessibleName('Following');
  for (const chip of chips) await expect(chip).toHaveText('Following');
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/slo`);
  await expect(control).toHaveCount(0);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/traffic`);
  await expect(control).toHaveAccessibleName('Following');
  await control.click();
  await expect(page.locator('.traffic-toolbar').getByRole('button', { name: 'Paused' })).toBeVisible();
});

test('Traffic and Trace have the request filter, and a filter set in one view holds in the next', async ({ page, ownServer }) => {
  await fetch(`${ownServer.origin}/get-me`);
  await fetch(`${ownServer.origin}/post-me`, { method: 'POST', body: 'x' });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/traffic`);
  const rows = page.getByRole('listbox', { name: 'Requests' }).getByRole('option').filter({ hasText: '-me' });
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Request filter' }).click();
  const filter = page.getByRole('region', { name: 'Request filter' });
  await filter.getByLabel('Method').selectOption('POST');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('/post-me');
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/sessions`);
  await expect(page.getByRole('button', { name: 'Request filter' })).toBeVisible();
  await page.getByRole('button', { name: 'Request filter' }).click();
  await expect(page.getByRole('region', { name: 'Request filter' }).getByLabel('Method')).toHaveValue('POST');
});

test('Traffic and Trace show the log-pressure banner', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'configuration', { metricsEnabled: true, maxLogEntries: 5 });
  for (let i = 0; i < 10; i++) await fetch(`${ownServer.origin}/p${i}`);
  for (const view of ['traffic', 'sessions']) {
    await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/${view}`);
    await expect(page.getByRole('status').filter({ hasText: 'The event log is full' })).toBeVisible();
  }
});

test('a breakpoint session closes once no workspace targets its server', async ({ page, server, ownServer }) => {
  const sockets: { url: string; closed: boolean }[] = [];
  page.on('websocket', (socket) => {
    const entry = { url: socket.url(), closed: false };
    sockets.push(entry);
    socket.on('close', () => (entry.closed = true));
  });
  const callback = (origin: string) => sockets.filter((s) => s.url.includes(`:${new URL(origin).port}/`) && s.url.includes('callback'));
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  await page.getByRole('banner').getByRole('button', { name: 'New workspace' }).click();
  await page.getByRole('button', { name: 'Server of Workspace 2' }).click();
  const dialog = page.getByRole('dialog', { name: 'Server of Workspace 2' });
  await dialog.getByLabel('Host').fill('127.0.0.1');
  await dialog.getByLabel('Port').fill(new URL(ownServer.origin).port);
  await dialog.getByRole('button', { name: 'Check and use' }).click();
  await expect(dialog).toBeHidden();
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/breakpoints`);
  await expect.poll(() => callback(ownServer.origin).length).toBeGreaterThan(0);
  expect(callback(ownServer.origin).some((s) => !s.closed)).toBe(true);
  await page.getByRole('button', { name: 'Server of Workspace 2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Follow the page URL' }).click();
  await expect.poll(() => callback(ownServer.origin).every((s) => s.closed)).toBe(true);
});

test('the configuration dialog edits the generated-examples group', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en`);
  await page.getByRole('button', { name: 'Server configuration' }).click();
  const dialog = page.getByRole('dialog', { name: 'Server configuration' });
  const box = dialog.getByRole('checkbox', { name: /Realistic values in generated examples/ });
  await expect(dialog.getByText('Generated examples', { exact: true })).toBeVisible();
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.getByRole('status').filter({ hasText: 'generateRealisticExampleValues applied' })).toBeVisible();
  const config = await (await fetch(`${ownServer.origin}/mockserver/configuration`)).json();
  expect(config.generateRealisticExampleValues).toBe(true);
});

test('the analytics banner links to our page on what the dashboard sends', async ({ page }) => {
  const analytics = await startServer({ MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT: 'http://127.0.0.1:9', MOCKSERVER_DASHBOARD_ANALYTICS_KEY: 'k' });
  try {
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    await page.goto(`${analytics.origin}/mockserver/dashboard/?lang=en`);
    const link = page.getByRole('status').getByRole('link', { name: 'Learn more' });
    await expect(link).toHaveAttribute('href', /\/guide\/dashboard-privacy\/$/);
    expect(await link.getAttribute('href')).not.toContain('mock-server.com');
  } finally {
    await dispose(analytics);
  }
});
