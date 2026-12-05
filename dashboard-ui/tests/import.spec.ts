// The import form against a real server, opened from Get Started: every format goes to the endpoint that takes it, and
// the form says what the server made of it: expectations created, recorded lines skipped, OpenAPI load problems, a
// loaded AsyncAPI spec or descriptor set, or the server's error.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const fixture = (path: string) => fileURLToPath(new URL(path, import.meta.url));

async function openImport(page: Page, origin: string, format: string) {
  await page.goto(`${origin}/mockserver/dashboard/?lang=en#/get-started`);
  await page.getByRole('button', { name: 'Import OpenAPI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.getByLabel('Format').selectOption(format);
  return dialog;
}

const OPENAPI = `openapi: 3.0.0
info: {title: Pets, version: "1"}
paths:
  /pets:
    get:
      operationId: listPets
      responses:
        "200":
          description: ok
          content:
            application/json:
              example: [{"id": 1}]
`;

test('an OpenAPI document becomes one expectation per operation', async ({ page, ownServer }) => {
  const dialog = await openImport(page, ownServer.origin, 'openapi');
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await dialog.getByLabel('Document').fill(OPENAPI);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('1 expectation created or updated.');
  await expect(dialog.getByLabel('Document')).toHaveValue('');
  const answer = await fetch(`${ownServer.origin}/pets`);
  expect(await answer.json()).toEqual([{ id: 1 }]);
});

test('OpenAPI load problems are listed by kind, and the text stays when nothing was made of it', async ({ page, ownServer }) => {
  const dialog = await openImport(page, ownServer.origin, 'openapi');
  const broken = 'openapi: 3.0.0\npaths: {}';
  await dialog.getByLabel('Document').fill(broken);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog).toContainText('The spec has 1 problem:');
  await expect(dialog).toContainText("required field 'info' is missing");
  await expect(dialog).toContainText('No expectations were created.');
  await expect(dialog.getByLabel('Document')).toHaveValue(broken);
});

test('a HAR archive and recorded traffic are imported, skipped lines counted', async ({ page, ownServer }) => {
  const har = { log: { version: '1.2', entries: [{ request: { method: 'GET', url: 'http://x/from-har', headers: [] }, response: { status: 200, headers: [], content: { text: 'ok', mimeType: 'text/plain' } } }] } };
  const dialog = await openImport(page, ownServer.origin, 'har');
  await dialog.getByLabel('Document').fill(JSON.stringify(har));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('1 expectation created or updated.');
  expect(await (await fetch(`${ownServer.origin}/from-har`)).text()).toBe('ok');

  await dialog.getByLabel('Format').selectOption('recording');
  await dialog.getByLabel('Document').fill('{"httpRequest":{"method":"GET","path":"/rec"},"httpResponse":{"statusCode":200}}\nnot json\n');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('1 recorded request put back into the log.');
  await expect(dialog.getByRole('status')).toContainText('1 line could not be read and was skipped.');
});

test('WSDL, GraphQL and AsyncAPI go to their own endpoints', async ({ page, ownServer }) => {
  const dialog = await openImport(page, ownServer.origin, 'wsdl');
  await dialog.getByLabel('Document').fill(readFileSync(fixture('./fixtures/weather.wsdl'), 'utf8'));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('expectation');

  await dialog.getByLabel('Format').selectOption('graphql');
  await dialog.getByLabel('Path the queries arrive at').fill('/gql');
  await dialog.getByLabel('Document').fill('type Query { hello: String }');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('1 expectation created or updated.');

  await dialog.getByLabel('Format').selectOption('asyncapi');
  await dialog.getByLabel('Document').fill('asyncapi: 2.6.0\ninfo: {title: Orders, version: "1"}\nchannels:\n  orders:\n    subscribe:\n      message:\n        payload: {type: object}\n');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Loaded Orders: 1 channel.');
  const expectations = await (await fetch(`${ownServer.origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json();
  expect(expectations.some((e: { httpRequest?: { path?: string } }) => e.httpRequest?.path === '/gql')).toBe(true);
});

test('a gRPC descriptor set is uploaded as a file', async ({ page, ownServer }) => {
  const dialog = await openImport(page, ownServer.origin, 'grpc');
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await dialog.getByLabel('File to import').setInputFiles(fixture('../../tests/files/grpc/greeting.dsc'));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Descriptor set loaded');
  const services = await (await fetch(`${ownServer.origin}/mockserver/grpc/services`, { method: 'PUT' })).text();
  expect(services).toContain('Greet');
});

test('a document the server cannot read shows its error', async ({ page, ownServer }) => {
  const dialog = await openImport(page, ownServer.origin, 'detect');
  await dialog.getByLabel('Document').fill('{"neither":"format"}');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('The server did not import it.');
  await alert.getByText('What the server said').click();
  await expect(alert).toContainText('unable to auto-detect import format');
});

test('the import form speaks Spanish', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=es#/get-started`);
  await page.getByRole('button', { name: 'Importar OpenAPI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar' });
  await expect(dialog.getByLabel('Formato')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Importar', exact: true })).toHaveAttribute('title', 'Pegue primero el documento');
});
