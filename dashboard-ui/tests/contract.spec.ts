// Contract against a real server: the server mocks a small pet service, one of whose answers breaks the spec. The live
// test runs every operation against it, then one alone; the traffic validation checks what it recorded; the view
// speaks Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const SPEC = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets': { get: { operationId: 'listPets', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } } } } } },
    '/pets/{id}': {
      get: {
        operationId: 'getPet',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } },
      },
    },
  },
  components: { schemas: { Pet: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } } },
});

async function petService(origin: string): Promise<void> {
  await fetch(`${origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify([
      { httpRequest: { path: '/pets' }, httpResponse: { body: { type: 'JSON', json: [{ id: 1 }] } } },
      { httpRequest: { path: '/pets/.*' }, httpResponse: { body: { type: 'JSON', json: { id: 'not a number' } } } },
    ]),
  });
}

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/contract`);

test('tests a live service operation by operation, then one operation alone', async ({ page, ownServer }) => {
  await petService(ownServer.origin);
  await open(page, ownServer.origin);
  const run = page.getByRole('button', { name: 'Test the service' });
  await expect(run).toBeDisabled();
  await expect(page.getByText('Give the spec: a URL')).toBeVisible();
  await page.getByLabel('OpenAPI spec').fill(SPEC);
  await expect(page.getByText('Give the base URL of the service under test.')).toBeVisible();
  await page.getByLabel('Base URL of the service').fill(ownServer.origin);
  await run.click();
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report.getByRole('status')).toContainText('2 operations: 1 passed, 1 failed');
  await expect(report.getByRole('row').filter({ hasText: 'listPets' })).toContainText('pass');
  const broken = report.getByRole('row').filter({ hasText: 'getPet' });
  await expect(broken).toContainText('fail');
  await expect(broken).toContainText('string found, integer expected');

  await page.getByLabel('Operation ID (optional)').fill('listPets');
  await run.click();
  await expect(report.getByRole('status')).toContainText('1 operation: 1 passed, 0 failed');
});

test('validates the recorded traffic, an unknown path without an operation', async ({ page, ownServer }) => {
  await petService(ownServer.origin);
  await fetch(`${ownServer.origin}/pets`);
  await fetch(`${ownServer.origin}/pets/7`);
  await fetch(`${ownServer.origin}/unknown`);
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Recorded traffic' }).click();
  await expect(page.getByLabel('Base URL of the service')).toHaveCount(0);
  await page.getByLabel('OpenAPI spec').fill(SPEC);
  await page.getByRole('button', { name: 'Validate the traffic' }).click();
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report.getByRole('status')).toContainText('3 requests: 1 passed, 2 failed');
  await expect(report.getByRole('row').filter({ hasText: '/pets/7' })).toContainText('GET /pets/{id}');
  await expect(report.getByRole('row').filter({ hasText: '/unknown' })).toContainText('no operation');
});

test('shows why the server refused a run', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('OpenAPI spec').fill('{"not":"a spec"');
  await page.getByLabel('Base URL of the service').fill(ownServer.origin);
  await page.getByRole('button', { name: 'Test the service' }).click();
  await expect(page.getByRole('alert')).toContainText('The server did not run the test.');
});

test('Contract speaks Russian', async ({ page, ownServer }) => {
  await petService(ownServer.origin);
  await open(page, ownServer.origin, 'ru');
  await page.getByLabel('Спецификация OpenAPI').fill(SPEC);
  await page.getByLabel('Базовый URL сервиса').fill(ownServer.origin);
  await page.getByRole('button', { name: 'Проверить сервис' }).click();
  await expect(page.getByRole('region', { name: 'Отчёт' }).getByRole('status')).toContainText('2 операции: успешно 1, с ошибками 1');
});
