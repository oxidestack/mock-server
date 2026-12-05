// Metrics against a real server: the off state and turning metrics on, then the totals, quantiles, charts, capacity
// and process figures as traffic arrives, and the view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/metrics`);
const configure = (origin: string, settings: object) =>
  fetch(`${origin}/mockserver/configuration`, { method: 'PUT', body: JSON.stringify(settings) });

async function traffic(origin: string) {
  await fetch(`${origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify({ httpRequest: { path: '/hit' }, httpResponse: { statusCode: 200 } }) });
  for (let i = 0; i < 3; i++) {
    await fetch(`${origin}/hit`);
    await fetch(`${origin}/miss`);
  }
}

test('says metrics are off and turns them on for the running server', async ({ page, ownServer }) => {
  await configure(ownServer.origin, { metricsEnabled: false });
  await open(page, ownServer.origin);
  await expect(page.getByText('Metrics are off on this server.')).toBeVisible();
  await expect(page.getByText(/MOCKSERVER_METRICS_ENABLED=true/)).toBeVisible();
  await expect(page.locator('.metrics-status')).toHaveText('Off');
  await page.getByRole('button', { name: 'Turn metrics on' }).click();
  await expect(page.locator('.metrics-status')).toHaveText('Live');
  await expect(page.getByText('Requests received')).toBeVisible();
});

test('shows the totals, latency, charts, capacity and the process', async ({ page, ownServer }) => {
  await configure(ownServer.origin, { metricsEnabled: true });
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(page.locator('.metrics-status')).toHaveText('Live');
  await expect(page.getByText(/^Version \d+\.\d+/)).toBeVisible();
  const card = (label: string) =>
    page.locator('.metric-card').filter({ has: page.getByText(label, { exact: true }) }).locator('.metric-value');
  // the browser's own favicon request is not matched either, so only the matched count is exact
  await expect(card('Matched')).toHaveText('3');
  await expect(card('Not matched')).toHaveText(/^\d+$/);
  await expect(card('Latency p95')).toHaveText(/ms$/);
  await expect(page.getByText('Collecting data: the chart appears after two readings.').first()).toBeVisible();
  // the second reading draws the charts
  await traffic(ownServer.origin);
  await expect(card('Matched')).toHaveText('6', { timeout: 10_000 });
  await expect(page.getByRole('img', { name: 'Throughput, requests per second' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Requests per reading' })).toBeVisible();
  await expect(page.locator('.chart-legend').getByText('Not matched')).toBeVisible();
  await expect(page.getByRole('row', { name: /^Event log, entries retained/ })).toContainText(/ of /);
  await expect(page.getByRole('meter', { name: 'Event log, entries retained' })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Expectation store, bytes/ })).toContainText('no cap');
  await expect(card('Resident memory')).toHaveText(/MiB$/);
  // one expectation per traffic() call, counted by its action
  await expect(page.getByRole('row', { name: /^response/ })).toContainText('2');
});

test('Metrics speaks Russian', async ({ page, ownServer }) => {
  await configure(ownServer.origin, { metricsEnabled: true });
  await open(page, ownServer.origin, 'ru');
  await expect(page.locator('.metrics-status')).toHaveText('В реальном времени');
  await expect(page.getByText('Получено запросов')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Заполненность' })).toBeVisible();
});
