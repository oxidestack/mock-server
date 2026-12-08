// Explain unmatched (a mock that missed a request fixed from the dashboard) and the matcher playground, from the Tools menu, against a real server.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) });
const home = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/`);
const tool = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name }).click();
};


test('explains an unmatched request and applies the fix to the mock', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  await put(origin, 'expectation', { id: 'pets-mock', httpRequest: { method: 'GET', path: '/pets' }, httpResponse: { statusCode: 200, body: 'pets' } });
  expect((await fetch(`${origin}/pet`)).status).toBe(404);
  await home(page, origin);
  await tool(page, /^Explain unmatched requests/);
  const dialog = page.getByRole('dialog', { name: 'Explain unmatched requests' });
  const request = dialog.getByRole('region', { name: 'GET /pet' });
  await expect(request).toBeVisible();
  await expect(request.getByText('closest')).toBeVisible();
  await expect(request.getByText('Suggested fix')).toBeVisible();
  await request.getByRole('button', { name: 'Apply the fix' }).click();
  await expect(page.getByText('The mock is changed.')).toBeVisible();
  await expect.poll(async () => (await fetch(`${origin}/pet`)).status).toBe(200);
});

test('tries a matcher on a sample request from the bar', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { method: 'POST', path: '/orders' }, httpResponse: { body: 'ok' } });
  await home(page, ownServer.origin);
  await tool(page, /^Matcher playground/);
  const dialog = page.getByRole('dialog', { name: 'Would this mock match?' });
  await expect(dialog.getByText('It would match.')).toBeVisible();
  await dialog.getByLabel('Request matcher (JSON)').fill('{"method":"POST","path":"/orders"}');
  await expect(dialog.getByText('It would not match.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Fill the sample from the matcher' }).click();
  await expect(dialog.getByText('It would match.')).toBeVisible();
  await dialog.getByLabel('Take it from a mock').selectOption({ label: 'POST /orders' });
  await expect(dialog.getByLabel('Request matcher (JSON)')).toHaveValue(/"\/orders"/);
});
