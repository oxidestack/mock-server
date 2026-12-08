// The Pact tool (export, verify, import) and the AsyncAPI tool (status, load, HTTP mocks, verify) from the Tools menu, against a real server.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) });
const home = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/`);
const tool = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name }).click();
};


test('exports the mocks as a Pact contract and verifies a contract against them', async ({ page, ownServer, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const origin = ownServer.origin;
  await put(origin, 'expectation', { httpRequest: { method: 'GET', path: '/hello' }, httpResponse: { statusCode: 200, body: 'hi' } });
  await home(page, origin);
  await tool(page, /^Pact contracts/);
  const dialog = page.getByRole('dialog', { name: 'Pact contracts' });
  await dialog.getByLabel('Consumer name').fill('web');
  await dialog.getByLabel('Provider name').fill('api');
  await dialog.getByRole('button', { name: 'Show' }).click();
  const exported = await dialog.getByLabel('The contract').innerText();
  expect(exported).toContain('"/hello"');
  expect(exported).toContain('web');
  await dialog.getByRole('tab', { name: 'Verify' }).click();
  const contract = (path: string) => JSON.stringify({ consumer: { name: 'web' }, provider: { name: 'api' }, interactions: [{ description: 'hello', request: { method: 'GET', path }, response: { status: 200, body: 'hi' } }], metadata: { pactSpecification: { version: '2.0.0' } } });
  await dialog.getByLabel('Pact contract (JSON)').fill(contract('/hello'));
  await dialog.getByRole('button', { name: 'Verify' }).click();
  await expect(dialog.getByText('Every interaction is served as the contract expects.')).toBeVisible();
  await dialog.getByLabel('Pact contract (JSON)').fill(contract('/missing'));
  await dialog.getByRole('button', { name: 'Verify' }).click();
  await expect(dialog.getByText('Some interactions are not served as the contract expects.')).toBeVisible();
  await expect(dialog.getByText('no matching expectation found')).toBeVisible();
  await dialog.getByLabel('Pact contract (JSON)').fill('{}');
  await dialog.getByRole('button', { name: 'Verify' }).click();
  await expect(dialog.getByRole('alert')).toContainText('interaction');
  await dialog.getByRole('tab', { name: 'Import' }).click();
  await expect(dialog.locator('form.import-form')).toBeVisible();
});

test('loads an AsyncAPI spec, writes HTTP mocks from it and verifies messages', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  const spec = JSON.stringify({
    asyncapi: '2.6.0',
    info: { title: 'Orders API', version: '1.0.0' },
    channels: { 'orders.created': { subscribe: { message: { payload: { type: 'string' }, examples: [{ payload: 'created!' }] } } } },
  });
  await home(page, origin);
  await tool(page, /^AsyncAPI/);
  const dialog = page.getByRole('dialog', { name: 'AsyncAPI' });
  await expect(dialog.getByText('No spec is loaded.')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Load a spec' }).click();
  await dialog.getByLabel('Document', { exact: true }).fill(spec);
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog.getByText(/Orders API/)).toBeVisible();
  await dialog.getByRole('tab', { name: 'Status' }).click();
  await expect(dialog.getByText('Orders API')).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'orders.created' })).toBeVisible();

  await dialog.getByRole('tab', { name: 'HTTP mocks' }).click();
  await dialog.getByLabel('AsyncAPI spec (JSON or YAML)').fill(spec);
  await dialog.getByLabel('Path prefix for the channels').fill('/events');
  await dialog.getByRole('button', { name: 'Create the mocks' }).click();
  await expect(dialog.getByRole('region', { name: 'Created mocks' })).toContainText('GET /events/orders/created');
  expect(await (await fetch(`${origin}/events/orders/created`)).text()).toContain('created!');

  await dialog.getByRole('tab', { name: 'Verify messages' }).click();
  await dialog.getByLabel('Channel').fill('orders.created');
  await dialog.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(dialog.getByText('Not verified. The server says:')).toBeVisible();
  await dialog.getByLabel('Count').selectOption('exactly');
  await dialog.getByRole('textbox', { name: 'Messages' }).fill('0');
  await dialog.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(dialog.getByText('Verified: the messages match.')).toBeVisible();
});
