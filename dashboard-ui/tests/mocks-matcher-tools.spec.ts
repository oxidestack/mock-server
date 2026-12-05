// The matcher tools against a real server: a date-time matcher built in its dialog and registered, Try It sending a
// derived request to the server and showing the registered mock's answer, and the playground's verdicts.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = async (page: Page, origin: string, lang = 'en') => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/composer`);
  await page.getByRole('tab', { name: lang === 'es' ? 'Avanzado' : 'Advanced' }).click();
};

test('a date-time matcher is built in its dialog and registered', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/since');
  await page.getByRole('button', { name: 'Date-time matcher…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Date-time matcher' });
  await dialog.getByLabel('Where').selectOption('query');
  await dialog.getByLabel('Name').fill('from');
  await dialog.getByLabel('Date-time').fill('yesterday');
  await expect(dialog.getByRole('button', { name: 'Add to the matcher' })).toBeDisabled();
  await dialog.getByLabel('Date-time').fill('now -2 days');
  await dialog.getByLabel('Time zone').fill('Europe/Madrid');
  await dialog.getByRole('button', { name: 'Add to the matcher' }).click();
  await expect(page.getByLabel('Query parameters')).toHaveValue('from={"after":"now -2 days","zone":"Europe/Madrid"}');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(JSON.stringify(e!.httpRequest.queryStringParameters)).toContain('"after":"now -2 days"');
  const today = new Date().toISOString().slice(0, 10);
  expect((await fetch(`${ownServer.origin}/since?from=${today}T00:00:00Z`)).status).toBe(200);
  expect((await fetch(`${ownServer.origin}/since?from=2001-01-01T00:00:00Z`)).status).toBe(404);
});

test('Try It sends the derived request and shows the answer', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Method').fill('POST');
  await page.getByLabel('Path', { exact: true }).fill('/try/{id}');
  await page.getByLabel('Path parameters').fill('id: 7');
  await page.getByLabel('Headers', { exact: true }).fill('X-Mode: test');
  await page.getByLabel('Status').fill('202');
  await page.getByLabel('Response body').fill('tried');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  await page.getByRole('button', { name: 'Try it' }).click();
  const dialog = page.getByRole('region', { name: 'Try it: send a request this mock should match' });
  await expect(dialog.getByLabel('Request')).toContainText('POST /try/7');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('202');
  await expect(dialog).toContainText('tried');
  await page.getByLabel('Headers', { exact: true }).fill('X-Mode: test\nCookie: a=1');
  await expect(dialog.getByText('The mock has changed since this request was derived.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Derive again' }).click();
  await expect(dialog).toContainText('Not sent, because a browser does not allow it: Cookie');
});

test('the playground says whether the draft would match, field by field, in Spanish too', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Method').fill('GET');
  await page.getByLabel('Path', { exact: true }).fill('/items/[0-9]+');
  await page.getByRole('button', { name: 'Test the matcher' }).click();
  const dialog = page.getByRole('dialog', { name: 'Would this mock match?' });
  await dialog.getByLabel('Sample request (JSON)').fill('{"method": "GET", "path": "/items/12"}');
  await expect(dialog.getByRole('status')).toHaveText('It would match.');
  await dialog.getByLabel('Sample request (JSON)').fill('{"method": "DELETE", "path": "/items/x"}');
  await expect(dialog.getByRole('status')).toHaveText('It would not match.');
  await expect(dialog.getByRole('row').filter({ hasText: 'method' })).toContainText('differs');
  await open(page, ownServer.origin, 'es');
  await page.getByRole('button', { name: 'Probar la coincidencia' }).click();
  await expect(page.getByRole('dialog', { name: '¿Coincidiría este mock?' })).toBeVisible();
});
