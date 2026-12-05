// Drift against a real server: a stub and a forward match the same path, the forward's upstream answers differently,
// and the server records each difference. The view lists them, narrows them to one expectation, clears them after a
// confirmation, opens the stub in Mocks, and speaks Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function makeDrift(origin: string): Promise<void> {
  const host = new URL(origin).host;
  const expectations = [
    { id: 'drift-upstream', httpRequest: { path: '/drift/upstream' }, httpResponse: { statusCode: 500, body: { type: 'JSON', json: { b: 2 } } } },
    { id: 'drift-stub', priority: 0, httpRequest: { path: '/drift/api' }, httpResponse: { statusCode: 200, body: { type: 'JSON', json: { a: 1 } } } },
    {
      id: 'drift-forward',
      priority: 10,
      httpRequest: { path: '/drift/api' },
      httpOverrideForwardedRequest: { requestOverride: { path: '/drift/upstream', headers: { Host: [host] } } },
    },
  ];
  await fetch(`${origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify(expectations) });
  await fetch(`${origin}/drift/api`);
}

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/drift`);

test('says so while there is no drift', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.getByText(/^No drift yet/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '0 records' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear…' })).toBeDisabled();
});

test('lists each difference with its severity, filters by expectation, and clears after asking', async ({ page, ownServer }) => {
  await makeDrift(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(page.getByRole('status').filter({ hasText: '4 records' })).toBeVisible();
  const status = page.getByRole('row').filter({ hasText: 'status code' });
  await expect(status).toContainText('statusCode');
  await expect(status).toContainText('200');
  await expect(status).toContainText('500');
  await expect(status).toContainText('100%');
  await expect(status.locator('.drift-severity')).toHaveText('breaking');
  await expect(page.getByRole('row').filter({ hasText: 'field added' }).locator('.drift-severity')).toHaveText('informational');
  await expect(page.getByRole('row').filter({ hasText: 'field removed' })).toContainText('$.a');

  await page.getByLabel('Expectation').fill('another-id');
  await expect(page.getByText('No drift recorded for the expectation another-id.')).toBeVisible();
  await page.getByLabel('Expectation').fill('drift-stub');
  await expect(page.getByRole('status').filter({ hasText: '4 records' })).toBeVisible();

  await page.getByRole('button', { name: 'Clear…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear the drift records?' });
  await expect(dialog).toContainText('The 4 drift records shown are removed');
  await dialog.getByRole('button', { name: 'Clear the drift records' }).click();
  await expect(page.getByText('Drift records cleared.')).toBeVisible();
  await expect(page.getByText('No drift recorded for the expectation drift-stub.')).toBeVisible();
  const left = await (await fetch(`${ownServer.origin}/mockserver/drift`)).json();
  expect(left.count).toBe(0);
});

test('an expectation of a record opens in Mocks', async ({ page, ownServer }) => {
  await makeDrift(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByRole('row').filter({ hasText: 'status code' }).getByRole('button', { name: 'drift-stub' }).click();
  await expect(page).toHaveURL(/#\/composer/);
  await expect(page.getByText('drift-stub').first()).toBeVisible();
});

test('Drift speaks Russian', async ({ page, ownServer }) => {
  await makeDrift(ownServer.origin);
  await open(page, ownServer.origin, 'ru');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Дрейф');
  await expect(page.getByRole('status').filter({ hasText: '4 записи' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Заглушка' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'код ответа' }).locator('.drift-severity')).toHaveText('ломающее');
});
