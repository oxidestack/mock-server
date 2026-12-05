// SLO against a real server: sampling switched on from the view, forwarded traffic through the server to itself, a
// failing and a passing verdict with observed values, validation keeping Verify disabled, and the view in Spanish.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/slo`);
const put = (origin: string, path: string, body: object) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });

/** Three forwarded requests answered 200 and one answered 503: an error rate of 0.25. */
async function forwarded(origin: string) {
  const host = new URL(origin).host;
  await put(origin, 'expectation', { httpRequest: { path: '/target' }, httpResponse: { statusCode: 200 } });
  await put(origin, 'expectation', { httpRequest: { path: '/broken' }, httpResponse: { statusCode: 503 } });
  for (const [from, to] of [['/via', '/target'], ['/via-broken', '/broken']]) {
    await put(origin, 'expectation', { httpRequest: { path: from }, httpOverrideForwardedRequest: { httpRequest: { path: to, headers: { Host: [host] } } } });
  }
  for (let i = 0; i < 3; i++) await fetch(`${origin}/via`);
  await fetch(`${origin}/via-broken`);
}

test('turns sampling on, then fails and passes objectives on forwarded traffic', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('main').getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText(/does not sample its forwarded traffic/)).toBeVisible();
  await page.getByRole('button', { name: 'Start sampling' }).click();
  await expect(page.getByText(/does not sample its forwarded traffic/)).toBeHidden();
  await forwarded(ownServer.origin);

  await page.getByLabel('Name').fill('checkout');
  await page.getByRole('button', { name: 'Add objective' }).click();
  const second = page.locator('.slo-objectives tbody tr').nth(1);
  await expect(second.getByLabel('Indicator')).toHaveValue('ERROR_RATE');
  await second.getByLabel('Threshold').fill('0.1');
  await page.getByRole('main').getByRole('button', { name: 'Verify' }).click();
  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(verdict.locator('.slo-result')).toHaveText('Fail');
  await expect(verdict).toContainText('checkout');
  await expect(verdict).toContainText('4 samples');
  const rate = verdict.getByRole('row', { name: /Error rate/ });
  await expect(rate).toContainText('25 %');
  await expect(rate).toContainText('Fail');
  await expect(verdict.getByRole('row', { name: /Latency p95/ })).toContainText('Pass');

  await second.getByLabel('Threshold').fill('0.5');
  await page.getByRole('main').getByRole('button', { name: 'Verify' }).click();
  await expect(verdict.locator('.slo-result')).toHaveText('Pass');
});

test('keeps Verify disabled while an input is invalid', async ({ page, server }) => {
  await open(page, server.origin);
  await page.getByLabel('Look back, seconds').fill('0');
  await expect(page.getByText('A number of seconds above zero.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Verify' })).toBeDisabled();
  await page.getByLabel('Look back, seconds').fill('60');
  await page.getByLabel('Indicator').selectOption('ERROR_RATE');
  await page.getByLabel('Threshold').fill('5');
  await expect(page.getByText('An error rate is a fraction from 0 to 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove objective' }).click();
  await expect(page.getByText('Add at least one objective.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Verify' })).toBeDisabled();
});

test('SLO speaks Spanish', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'configuration', { sloTrackingEnabled: true });
  await open(page, ownServer.origin, 'es');
  await page.getByRole('main').getByRole('button', { name: 'Verificar' }).click();
  await expect(page.getByRole('region', { name: 'Veredicto' }).locator('.slo-result')).toHaveText('No concluyente');
  await expect(page.getByText('0 muestras')).toBeVisible();
  await expect(page.getByText('No hay muestras en la ventana')).toBeVisible();
});
